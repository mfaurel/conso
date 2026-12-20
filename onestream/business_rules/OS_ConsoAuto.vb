'===================================================================================================
' Regle d'extensibilite (Extender) : OS_ConsoAuto
'
' Encadre une consolidation lancee par l'Outil OneStream (a la demande ou aux creneaux planifies).
' La sequence Data Management OS_ConsoAuto contient trois etapes :
'
'   1. OS_ConsoAuto_Start   Execute Business Rule, regle OS_ConsoAuto, parametre  Step=Start
'   2. OS_ConsoAuto_Calc    Calculate, type Consolidate (ou Force Consolidate), sur le cube,
'                           l'entite, le scenario et la periode voulus
'   3. OS_ConsoAuto_Report  Execute Business Rule, regle OS_ConsoAuto, parametre  Step=Report
'
' Variables envoyees par l'outil : RunId, Mode=Conso, Cube, Entity, Scenario, Time, CalcType et
' Payload (liste des controles du rapport, JSON en base64url).
'
' LANCEMENT PAR LE TASK SCHEDULER DE ONESTREAM : la tache planifiee ne fournit que Cube, Entity, Scenario,
' Time et CalcType (valeurs fixes saisies dans la tache). Sans RunId, l'etape Start en cree un
' ("sched-AAAAMMJJ-HHMMSS-xxxxxxxx") et l'etape Report retrouve le dernier lancement "sched-" non termine du
' meme utilisateur, cube, entite, scenario et periode. Un RunId "sched-" fourni par un appelant est refuse. Sans RunId (lancement planifie), les controles sont toujours ceux de SCHED_CHECKS ci-dessous (definis par l'administrateur) et tout Payload envoye est ignore.
'
' Journal (meme table que OS_MetadataSync, XFC_MetadataSyncLog) :
'   Mode = ConsoStart  : une ligne "started" des que OneStream a recu la demande (ou "refused") ;
'   Mode = ConsoReport : une ligne par controle (ok / ko / info / error) puis une ligne de synthese
'                        (LineNo 0, "finished" ou "finished_with_issues").
' L'outil relit ces lignes pour savoir que la consolidation est partie, puis qu'elle est terminee.
' Si l'etape 2 echoue, la sequence s'arrete : pas de ligne ConsoReport, l'outil le signale.
'
' A COMPILER ET TESTER SUR UNE APPLICATION DE DEVELOPPEMENT (ecrit pour 8.x / 9.x, non compile).
'===================================================================================================
Imports System
Imports System.Collections.Generic
Imports System.Data
Imports System.Linq
Imports System.Text
Imports System.Text.RegularExpressions
Imports Microsoft.VisualBasic
Imports Newtonsoft.Json.Linq
Imports OneStream.Shared.Common
Imports OneStream.Shared.Database
Imports OneStream.Shared.Engine
Imports OneStream.Shared.Wcf
Imports OneStream.Finance.Database
Imports OneStream.Finance.Engine

Namespace OneStream.BusinessRule.Extender.OS_ConsoAuto

    Public Class MainClass

        Private Const LOG_TABLE As String = "XFC_MetadataSyncLog"
        ' Utilisateurs autorises a LANCER une consolidation depuis l'outil. Ferme par defaut :
        ' liste vide = aucun lancement possible. Ex. {"jdupont", "mmartin"}.
        Private ReadOnly CONSO_USERS As String() = {}
        ' Controles du rapport pour les lancements planifies par OneStream (le Task Scheduler n'envoie pas de liste).
        ' Chaque ligne : Libelle ; fin du member script (A, C, V, F, O, I, U1-U8 seulement) ; valeur attendue ; tolerance.
        ' Ex. {"Bilan equilibre", "A#EcartBilan:C#Local:V#YTD:F#Top:O#Top:I#Top", "0", "1"}
        Private ReadOnly SCHED_CHECKS As String()() = {}

        Public Function Main(ByVal si As SessionInfo, ByVal globals As BRGlobals, ByVal api As Object, ByVal args As ExtenderArgs) As Object
            Try
                If args.FunctionType <> ExtenderFunctionType.ExecuteDataMgmtBusinessRuleStep Then Return Nothing
                Dim nvp = args.NameValuePairs
                Dim job As New ConsoJob With {
                    .RunId = nvp.XFGetValue("RunId", ""),
                    .Cube = nvp.XFGetValue("Cube", ""),
                    .Entity = nvp.XFGetValue("Entity", ""),
                    .Scenario = nvp.XFGetValue("Scenario", ""),
                    .Time = nvp.XFGetValue("Time", ""),
                    .CalcType = nvp.XFGetValue("CalcType", "Consolidate")
                }
                ' Periode relative acceptee dans la tache planifiee : "M" (mois en cours) ou "M-1" (mois precedent).
                job.Time = ResolveTime(job.Time)
                Dim step As String = nvp.XFGetValue("Step", "")
                ' Les identifiants "sched-" sont reserves aux lancements du planificateur : un appelant ne peut pas
                ' en fournir un pour se faire passer pour l'un d'eux.
                If Not String.IsNullOrWhiteSpace(job.RunId) AndAlso job.RunId.StartsWith("sched-", StringComparison.OrdinalIgnoreCase) Then
                    Throw New XFException(si, "OS_ConsoAuto : identifiant reserve au planificateur.")
                End If
                Dim scheduled As Boolean = String.IsNullOrWhiteSpace(job.RunId)
                If scheduled Then
                    ' Lancement par le Task Scheduler : pas de RunId fourni.
                    If step = "Start" Then
                        job.RunId = "sched-" & DateTime.Now.ToString("yyyyMMdd-HHmmss") & "-" & Guid.NewGuid().ToString("N").Substring(0, 8)
                    ElseIf step = "Report" Then
                        job.RunId = FindOpenScheduledRun(si, job)
                        If String.IsNullOrEmpty(job.RunId) Then Throw New XFException(si, "OS_ConsoAuto : aucun lancement planifie en attente de rapport pour ce perimetre et cet utilisateur.")
                    End If
                End If
                If String.IsNullOrWhiteSpace(job.RunId) OrElse Not Regex.IsMatch(job.RunId, "^[A-Za-z0-9_-]{1,80}$") Then Throw New XFException(si, "OS_ConsoAuto : RunId manquant ou invalide.")
                Dim pov As String = String.Format("{0} / {1} / {2}", job.Cube, job.Scenario, job.Time)

                ' Droit verifie AVANT toute etape (Start comme Report) : un parametre Step envoye par l'appelant
                ' ne permet pas de contourner le controle.
                If Not CONSO_USERS.Contains(si.UserName, StringComparer.OrdinalIgnoreCase) Then
                    InsertLog(si, job, "ConsoStart", 0, "", pov, job.CalcType, "refused", "Utilisateur absent de CONSO_USERS.")
                    Throw New XFException(si, "OS_ConsoAuto : lancement refuse pour " & si.UserName & " (absent de CONSO_USERS).")
                End If
                ' Noms de membres seuls : aucun ":" ni "#" qui permettrait d'ajouter une dimension au member script.
                For Each v In New String() {job.Cube, job.Entity, job.Scenario, job.Time}
                    If Not Regex.IsMatch(v, "^[\w .&\-]{1,100}$") Then Throw New XFException(si, "OS_ConsoAuto : nom de membre invalide (" & v & ").")
                Next

                Select Case step
                    Case "Start"
                        InsertLog(si, job, "ConsoStart", 0, job.Entity, pov, job.CalcType, "started", "Consolidation recue par OneStream.")

                    Case "Report"
                        Dim checks As JArray
                        If scheduled Then
                            ' Lancement planifie : controles definis dans la regle (SCHED_CHECKS) ; toute charge utile
                            ' envoyee par l'appelant est ignoree.
                            checks = New JArray()
                            For Each sc In SCHED_CHECKS
                                checks.Add(New JObject From {{"Label", sc(0)}, {"Script", sc(1)}, {"Expected", sc(2)}, {"Tolerance", sc(3)}})
                            Next
                        Else
                            checks = JArray.Parse(DecodeBase64Url(nvp.XFGetValue("Payload", "")))
                        End If
                        Dim lineNo As Integer = 1, ko As Integer = 0
                        For Each tok As JToken In checks
                            Dim c = CType(tok, JObject)
                            Dim label As String = c.Value(Of String)("Label")
                            Dim script As String = c.Value(Of String)("Script")
                            Try
                                ' Le controle donne la fin du member script ; cube, entite, scenario et periode
                                ' sont ceux de la consolidation. Ex. "A#EcartBilan:C#Local:V#YTD:F#Top:O#Top:I#Top"
                                ' Seules les dimensions A, C, V, F, O, I et U1 a U8 sont permises : impossible de lire
                                ' une autre entite, un autre scenario, une autre periode ou un autre cube.
                                If Not ScriptAllowed(script) Then Throw New XFException(si, "Script de controle refuse : dimensions permises A, C, V, F, O, I, U1 a U8, sans E#, S#, T# ni Cb#.")
                                Dim fullScript As String = String.Format("E#{0}:S#{1}:T#{2}:{3}", job.Entity, job.Scenario, job.Time, script)
                                Dim cell = BRApi.Finance.Data.GetDataCellUsingMemberScript(si, job.Cube, fullScript)
                                Dim value As Decimal = cell.DataCellEx.DataCell.CellAmount
                                Dim expected As String = c.Value(Of String)("Expected")
                                Dim status As String = "info"
                                If Not String.IsNullOrWhiteSpace(expected) Then
                                    Dim tol As Decimal = 0D
                                    Decimal.TryParse(c.Value(Of String)("Tolerance"), Globalization.NumberStyles.Any, Globalization.CultureInfo.InvariantCulture, tol)
                                    Dim exp As Decimal = Decimal.Parse(expected, Globalization.CultureInfo.InvariantCulture)
                                    status = If(Math.Abs(value - exp) <= tol, "ok", "ko")
                                End If
                                If status = "ko" Then ko += 1
                                InsertLog(si, job, "ConsoReport", lineNo, label, value.ToString(Globalization.CultureInfo.InvariantCulture), expected, status, fullScript)
                            Catch exCheck As Exception
                                ko += 1
                                InsertLog(si, job, "ConsoReport", lineNo, label, Nothing, c.Value(Of String)("Expected"), "error", Left(exCheck.Message, 1900))
                            End Try
                            lineNo += 1
                        Next
                        InsertLog(si, job, "ConsoReport", 0, job.Entity, Nothing, job.CalcType,
                                  If(ko = 0, "finished", "finished_with_issues"),
                                  String.Format("Consolidation {0} / {1} terminee : {2} controle(s), {3} anomalie(s).", pov, job.Entity, checks.Count, ko))

                    Case Else
                        Throw New XFException(si, "OS_ConsoAuto : parametre Step attendu (Start ou Report) dans l'etape Data Management.")
                End Select

                BRApi.ErrorLog.LogMessage(si, String.Format("OS_ConsoAuto run={0} etape={1} {2} {3}", job.RunId, nvp.XFGetValue("Step", ""), pov, job.Entity))
                Return Nothing
            Catch ex As Exception
                Throw ErrorHandler.LogWrite(si, New XFException(si, ex))
            End Try
        End Function

        ''' <summary>Dernier lancement planifie (RunId sched-...) demarre par le MEME utilisateur, avec les memes cube, entite,
        ''' scenario et periode (memorises a l'etape Start), et qui n'a pas encore de rapport.</summary>
        Private Function FindOpenScheduledRun(ByVal si As SessionInfo, ByVal job As ConsoJob) As String
            Dim sql As String = "SELECT TOP 1 s.RunId FROM " & LOG_TABLE & " s WHERE s.Mode = 'ConsoStart' AND s.Status = 'started' AND s.RunId LIKE 'sched-%'" &
                " AND s.DimName = @Cube AND s.MemberName = @Entity AND s.BeforeValue = @Pov AND s.UserName = @User AND NOT EXISTS (SELECT 1 FROM " & LOG_TABLE & " r WHERE r.RunId = s.RunId AND r.Mode = 'ConsoReport' AND r.LineNo = 0)" &
                " ORDER BY s.LogId DESC"
            Dim p As New List(Of DbParamInfo) From {
                New DbParamInfo("@Cube", job.Cube), New DbParamInfo("@Entity", job.Entity),
                New DbParamInfo("@Pov", String.Format("{0} / {1} / {2}", job.Cube, job.Scenario, job.Time)),
                New DbParamInfo("@User", si.UserName)}
            Using dbConn As DbConnInfo = BRApi.Database.CreateApplicationDbConnInfo(si)
                Dim dt As DataTable = BRApi.Database.ExecuteSql(dbConn, sql, p, False)
                If dt IsNot Nothing AndAlso dt.Rows.Count > 0 Then Return Convert.ToString(dt.Rows(0)(0))
            End Using
            Return ""
        End Function

        Private Shared Function ResolveTime(ByVal t As String) As String
            Dim d As DateTime = DateTime.Now
            Select Case If(t, "").Trim().ToUpperInvariant()
                Case "M" : Return d.Year.ToString() & "M" & d.Month.ToString()
                Case "M-1" : d = d.AddMonths(-1) : Return d.Year.ToString() & "M" & d.Month.ToString()
                Case Else : Return t
            End Select
        End Function

        Private Shared Function ScriptAllowed(ByVal script As String) As Boolean
            If String.IsNullOrWhiteSpace(script) OrElse script.Length > 400 Then Return False
            For Each part In script.Split(":"c)
                If Not Regex.IsMatch(part.Trim(), "^(A|C|V|F|O|I|U[1-8])#[\w .&\-]{1,100}$") Then Return False
            Next
            Return True
        End Function

        Private Function DecodeBase64Url(ByVal s As String) As String
            If String.IsNullOrEmpty(s) Then Return "[]"
            Dim b64 As String = s.Replace("-"c, "+"c).Replace("_"c, "/"c)
            Select Case b64.Length Mod 4
                Case 2 : b64 &= "=="
                Case 3 : b64 &= "="
            End Select
            Return Encoding.UTF8.GetString(Convert.FromBase64String(b64))
        End Function

        Private Sub InsertLog(ByVal si As SessionInfo, ByVal job As ConsoJob, ByVal mode As String, ByVal lineNo As Integer, ByVal memberName As String,
                              ByVal beforeValue As String, ByVal afterValue As String, ByVal status As String, ByVal message As String)
            Dim sql As String = "INSERT INTO " & LOG_TABLE &
                " (RunId, Mode, ChangeType, DimName, LineNo, MemberName, BeforeValue, AfterValue, Status, Message, UserName)" &
                " VALUES (@RunId, @Mode, @ChangeType, @DimName, @LineNo, @MemberName, @BeforeValue, @AfterValue, @Status, @Message, @UserName)"
            Dim p As New List(Of DbParamInfo) From {
                New DbParamInfo("@RunId", job.RunId),
                New DbParamInfo("@Mode", mode),
                New DbParamInfo("@ChangeType", "conso"),
                New DbParamInfo("@DimName", job.Cube),
                New DbParamInfo("@LineNo", lineNo),
                New DbParamInfo("@MemberName", If(memberName, "")),
                New DbParamInfo("@BeforeValue", If(CObj(beforeValue), DBNull.Value)),
                New DbParamInfo("@AfterValue", If(CObj(afterValue), DBNull.Value)),
                New DbParamInfo("@Status", status),
                New DbParamInfo("@Message", If(CObj(message), DBNull.Value)),
                New DbParamInfo("@UserName", si.UserName)
            }
            Using dbConn As DbConnInfo = BRApi.Database.CreateApplicationDbConnInfo(si)
                BRApi.Database.ExecuteActionQuery(dbConn, sql, p, False, True)
            End Using
        End Sub

        Private Class ConsoJob
            Public RunId As String
            Public Cube As String
            Public Entity As String
            Public Scenario As String
            Public Time As String
            Public CalcType As String
        End Class

    End Class

End Namespace
