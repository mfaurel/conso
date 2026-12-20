'===================================================================================================
' Regle d'extensibilite (Extender) : OS_MetadataSync
'
' Appelee par une etape Data Management (type "Execute Business Rule"), elle-meme dans la
' sequence OS_MetadataSync, lancee depuis le poste de l'utilisateur par l'Outil OneStream
' (page HTML locale) via l'API REST DataManagement/ExecuteSequence.
'
' Variables de substitution recues (args.NameValuePairs) :
'   RunId        identifiant de l'execution (sert de cle dans le journal)
'   Mode         Ping (renvoie aussi l'identite de l'utilisateur) | Extract | DryRun | Apply
'   ChangeType   ud7_rename | add_entity | add_account | extract
'   DimType      UD7 | Entity | Account ...
'   DimName      nom de la dimension OneStream
'   Chunk        numero du lot (les changements sont envoyes par lots)
'   MemberFilter (Extract) filtre de membres, ex. U7#Root.Descendants
'   Payload      JSON des changements encode en base64url (pas de virgule ni de '=')
'
' Chaque ligne traitee produit une ligne dans XFC_MetadataSyncLog : valeur lue AVANT, valeur
' demandee, statut, message, utilisateur. L'outil relit cette table pour construire son journal.
'
' Garde-fous :
'   * DryRun ne sauvegarde RIEN : il lit l'etat reel et dit ce qui serait fait.
'   * Apply verifie que la valeur actuelle est toujours celle vue au plan (sinon "conflict").
'   * La creation de membres est desactivee par defaut (ENABLE_CREATE) tant qu'elle n'a pas ete
'     validee sur une application de test : voir onestream/README.md.
'
' A COMPILER ET TESTER SUR UNE APPLICATION DE DEVELOPPEMENT : les signatures BRApi peuvent varier
' selon la version OneStream (ecrit pour 8.x / 9.x).
'===================================================================================================
Imports System
Imports System.Collections.Generic
Imports System.Data
Imports System.Linq
Imports System.Text
Imports Microsoft.VisualBasic
Imports Newtonsoft.Json.Linq
Imports OneStream.Shared.Common
Imports OneStream.Shared.Database
Imports OneStream.Shared.Engine
Imports OneStream.Shared.Wcf
Imports OneStream.Finance.Database
Imports OneStream.Finance.Engine

Namespace OneStream.BusinessRule.Extender.OS_MetadataSync

    Public Class MainClass

        Private Const LOG_TABLE As String = "XFC_MetadataSyncLog"
        Private Const ENABLE_CREATE As Boolean = False   ' passer a True apres validation en dev
        Private Const RULE_VERSION As String = "3"      ' 3 : Extract ecrit une ligne par parent (hierarchies alternatives) ; lu par l'outil (panneau "Ou suis-je ?")
        ' Utilisateurs autorises a APPLIQUER (mode Apply). Ferme par defaut : liste vide = aucune
        ' application possible. Ex. {"jdupont", "mmartin"}. Tous les autres peuvent seulement faire
        ' Ping, Extract et DryRun (lecture seule).
        Private ReadOnly APPLY_USERS As String() = {}

        Public Function Main(ByVal si As SessionInfo, ByVal globals As BRGlobals, ByVal api As Object, ByVal args As ExtenderArgs) As Object
            Try
                If args.FunctionType <> ExtenderFunctionType.ExecuteDataMgmtBusinessRuleStep Then Return Nothing

                Dim nvp = args.NameValuePairs
                Dim ctx As New RunContext With {
                    .RunId = nvp.XFGetValue("RunId", ""),
                    .Mode = nvp.XFGetValue("Mode", "DryRun"),
                    .ChangeType = nvp.XFGetValue("ChangeType", ""),
                    .DimTypeName = nvp.XFGetValue("DimType", ""),
                    .DimName = nvp.XFGetValue("DimName", "")
                }
                If String.IsNullOrWhiteSpace(ctx.RunId) Then Throw New XFException(si, "OS_MetadataSync : RunId manquant.")
                If ctx.Mode = "Ping" Then
                    InsertLog(si, ctx, 0, "", Nothing, Nothing, "pong", "Regle joignable.")
                    WriteIdentity(si, ctx)
                    Return Nothing
                End If
                If ctx.Mode <> "Extract" AndAlso ctx.Mode <> "DryRun" AndAlso ctx.Mode <> "Apply" Then
                    Throw New XFException(si, "OS_MetadataSync : Mode inconnu " & ctx.Mode)
                End If
                If ctx.Mode = "Apply" AndAlso Not APPLY_USERS.Contains(si.UserName, StringComparer.OrdinalIgnoreCase) Then
                    Throw New XFException(si, "OS_MetadataSync : application refusee pour " & si.UserName & " (absent de APPLY_USERS).")
                End If

                ctx.DimTypeId = ResolveDimTypeId(ctx.DimTypeName)
                If ctx.Mode = "Extract" Then
                    Extract(si, ctx, nvp.XFGetValue("MemberFilter", ""))
                    Return Nothing
                End If

                Dim items As JArray = JArray.Parse(DecodeBase64Url(nvp.XFGetValue("Payload", "")))
                Dim done As Integer = 0
                For Each tok As JToken In items
                    Dim item = CType(tok, JObject)
                    Try
                        Select Case item.Value(Of String)("Op")
                            Case "UpdateDescription" : UpdateDescription(si, ctx, item)
                            Case "AddMember" : AddMember(si, ctx, item)
                            Case Else
                                WriteLog(si, ctx, item, Nothing, "error", "Operation inconnue : " & item.Value(Of String)("Op"))
                        End Select
                    Catch exItem As Exception
                        ' Une ligne en erreur n'arrete pas le lot : elle est journalisee.
                        WriteLog(si, ctx, item, Nothing, "error", Left(exItem.Message, 1900))
                    End Try
                    done += 1
                Next

                BRApi.ErrorLog.LogMessage(si, String.Format("OS_MetadataSync run={0} mode={1} type={2} dim={3} lot={4} : {5} ligne(s) traitee(s)",
                    ctx.RunId, ctx.Mode, ctx.ChangeType, ctx.DimName, nvp.XFGetValue("Chunk", "0"), done))
                Return Nothing

            Catch ex As Exception
                Throw ErrorHandler.LogWrite(si, New XFException(si, ex))
            End Try
        End Function

        '------------------------------------------------------------------------------- operations

        Private Sub UpdateDescription(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal item As JObject)
            Dim memberName As String = item.Value(Of String)("Member")
            Dim expectedBefore As String = item.Value(Of String)("Before")   ' Nothing si pas de snapshot
            Dim newDesc As String = item.Value(Of String)("After")

            Dim memInfo As MemberInfo = TryGetMember(si, ctx, memberName)
            If memInfo Is Nothing Then
                WriteLog(si, ctx, item, Nothing, "not_found", "Membre introuvable dans " & ctx.DimName)
                Return
            End If
            Dim current As String = memInfo.Member.Description

            If String.Equals(current, newDesc, StringComparison.Ordinal) Then
                WriteLog(si, ctx, item, current, "unchanged", "Deja a jour dans OneStream.")
                Return
            End If
            If expectedBefore IsNot Nothing AndAlso Not String.Equals(current, expectedBefore, StringComparison.Ordinal) Then
                WriteLog(si, ctx, item, current, "conflict",
                         "Valeur actuelle differente du snapshot (modifiee entre-temps ?) : rafraichir le snapshot et regenerer le plan.")
                Return
            End If

            If ctx.Mode = "DryRun" Then
                WriteLog(si, ctx, item, current, "would_update", "Dry run : aucune sauvegarde.")
                Return
            End If

            memInfo.Member.Description = newDesc
            ' saveMember=True, saveProperties=False, saveDescriptions=False, isNew=False
            BRApi.Finance.MemberAdmin.SaveMemberInfo(si, memInfo, True, False, False, TriStateBool.FalseValue)

            ' Relecture pour prouver l'ecriture
            Dim check As MemberInfo = TryGetMember(si, ctx, memberName)
            If check IsNot Nothing AndAlso String.Equals(check.Member.Description, newDesc, StringComparison.Ordinal) Then
                WriteLog(si, ctx, item, current, "updated", "Description mise a jour et relue.")
            Else
                WriteLog(si, ctx, item, current, "error", "Sauvegarde effectuee mais relecture differente.")
            End If
        End Sub

        Private Sub AddMember(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal item As JObject)
            Dim memberName As String = item.Value(Of String)("Member")
            Dim parentName As String = item.Value(Of String)("Parent")

            If TryGetMember(si, ctx, memberName) IsNot Nothing Then
                WriteLog(si, ctx, item, Nothing, "exists", "Le membre existe deja.")
                Return
            End If
            ' Le parent peut etre cree dans le meme lot (ordre du fichier) : en DryRun on ne peut pas le voir.
            Dim parentInfo As MemberInfo = TryGetMember(si, ctx, parentName)
            If parentInfo Is Nothing AndAlso ctx.Mode = "Apply" Then
                WriteLog(si, ctx, item, Nothing, "error", "Parent introuvable : " & parentName)
                Return
            End If

            If ctx.Mode = "DryRun" Then
                Dim msg As String = If(parentInfo Is Nothing,
                    "Dry run : parent " & parentName & " absent (OK s'il est cree plus haut dans le fichier).",
                    "Dry run : creation possible sous " & parentName & ".")
                WriteLog(si, ctx, item, Nothing, "would_create", msg)
                Return
            End If

            If Not ENABLE_CREATE Then
                WriteLog(si, ctx, item, Nothing, "error", "Creation desactivee (ENABLE_CREATE=False) : valider d'abord en developpement.")
                Return
            End If

            CreateMember(si, ctx, item, parentInfo)
            WriteLog(si, ctx, item, Nothing, "created", "Membre cree sous " & parentName & ".")
        End Sub

        ''' <summary>
        ''' Creation d'un membre + relation au parent.
        ''' A VALIDER EN DEVELOPPEMENT : constructeurs Member / MemberInfo / Relationship selon votre version.
        ''' Proprietes a renseigner ensuite selon le type (cf. item("Props")) :
        '''   Entity  : Currency, IsIC ; relation parent : % consolidation, % detention, methode (FullConsolidation...)
        '''   Account : AccountType, IsIC
        ''' </summary>
        Private Sub CreateMember(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal item As JObject, ByVal parentInfo As MemberInfo)
            Dim dimPk As DimPk = BRApi.Finance.Dim.GetDimPk(si, ctx.DimName)
            Dim objDim As OneStream.Shared.Wcf.Dim = BRApi.Finance.Dim.GetDim(si, ctx.DimName)

            Dim newMember As New Member(New MemberPk(dimPk.DimTypeId, DimConstants.Unknown),
                                        item.Value(Of String)("Member"), item.Value(Of String)("After"), dimPk.DimId)
            Dim props As New VaryingMemberProperties(dimPk.DimTypeId, DimConstants.Unknown, DimConstants.Unknown)
            Dim memInfo As New MemberInfo(newMember, props, Nothing, objDim, DimConstants.Unknown)
            Dim newPk As MemberPk = BRApi.Finance.MemberAdmin.SaveMemberInfo(si, memInfo, True, True, False, TriStateBool.TrueValue)

            Dim relPk As New RelationshipPk(dimPk.DimTypeId, parentInfo.Member.MemberId, newPk.MemberId)
            Dim rel As New Relationship(relPk, dimPk.DimId, RelationshipMovementType.InsertAsLastSibling, 1)
            Dim relInfo As New RelationshipInfo(rel, New VaryingRelationshipProperties(), DimConstants.Unknown)
            BRApi.Finance.MemberAdmin.SaveRelationshipInfo(si, relInfo, True, True, New RelationshipPositionOptions())

            ' TODO apres validation : appliquer item("Props") (devise, IC, type de compte, % et methode de consolidation)
        End Sub

        Private Sub Extract(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal memberFilter As String)
            Dim dimPk As DimPk = BRApi.Finance.Dim.GetDimPk(si, ctx.DimName)
            Dim members As List(Of MemberInfo) = BRApi.Finance.Members.GetMembersUsingFilter(si, dimPk, memberFilter, True)
            For Each mi As MemberInfo In members
                ' Une ligne par couple membre / parent : un membre present sous plusieurs parents (hierarchie alternative)
                ' produit plusieurs lignes, que l'outil regroupe. Sans parent : une seule ligne, parent vide.
                Dim parents As List(Of Member) = BRApi.Finance.Members.GetParents(si, dimPk, mi.Member.MemberId, False)
                If parents Is Nothing OrElse parents.Count = 0 Then
                    InsertLog(si, ctx, 0, mi.Member.Name, mi.Member.Description, "", "snapshot", Nothing)
                Else
                    For Each p As Member In parents
                        InsertLog(si, ctx, 0, mi.Member.Name, mi.Member.Description, p.Name, "snapshot", Nothing)
                    Next
                End If
            Next
            BRApi.ErrorLog.LogMessage(si, String.Format("OS_MetadataSync extract run={0} dim={1} : {2} membre(s)", ctx.RunId, ctx.DimName, members.Count))
        End Sub

        '------------------------------------------------------------------------------- utilitaires

        Private Function TryGetMember(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal name As String) As MemberInfo
            If String.IsNullOrWhiteSpace(name) Then Return Nothing
            Try
                Dim mi As MemberInfo = BRApi.Finance.Members.GetMemberInfo(si, ctx.DimTypeId, name, True)
                If mi Is Nothing OrElse mi.Member Is Nothing OrElse mi.Member.MemberId = DimConstants.Unknown Then Return Nothing
                ' Securite : le membre doit appartenir a la dimension cible
                Dim dimPk As DimPk = BRApi.Finance.Dim.GetDimPk(si, ctx.DimName)
                If mi.Member.DimId <> dimPk.DimId Then Return Nothing
                Return mi
            Catch
                Return Nothing
            End Try
        End Function

        Private Function ResolveDimTypeId(ByVal name As String) As Integer
            Select Case name
                Case "Entity" : Return DimTypeId.Entity
                Case "Account" : Return DimTypeId.Account
                Case "Flow" : Return DimTypeId.Flow
                Case "UD1" : Return DimTypeId.UD1
                Case "UD2" : Return DimTypeId.UD2
                Case "UD3" : Return DimTypeId.UD3
                Case "UD4" : Return DimTypeId.UD4
                Case "UD5" : Return DimTypeId.UD5
                Case "UD6" : Return DimTypeId.UD6
                Case "UD7" : Return DimTypeId.UD7
                Case "UD8" : Return DimTypeId.UD8
                Case Else : Throw New Exception("DimType non gere : " & name)
            End Select
        End Function

        Private Function DecodeBase64Url(ByVal s As String) As String
            Dim b64 As String = s.Replace("-"c, "+"c).Replace("_"c, "/"c)
            Select Case b64.Length Mod 4
                Case 2 : b64 &= "=="
                Case 3 : b64 &= "="
            End Select
            Return Encoding.UTF8.GetString(Convert.FromBase64String(b64))
        End Function

        Private Sub WriteLog(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal item As JObject,
                             ByVal beforeValue As String, ByVal status As String, ByVal message As String)
            InsertLog(si, ctx, item.Value(Of Integer)("Line"), item.Value(Of String)("Member"),
                      beforeValue, item.Value(Of String)("After"), status, message)
        End Sub

        Private Sub InsertLog(ByVal si As SessionInfo, ByVal ctx As RunContext, ByVal lineNo As Integer, ByVal memberName As String,
                              ByVal beforeValue As String, ByVal afterValue As String, ByVal status As String, ByVal message As String)
            Dim sql As String = "INSERT INTO " & LOG_TABLE &
                " (RunId, Mode, ChangeType, DimName, LineNo, MemberName, BeforeValue, AfterValue, Status, Message, UserName)" &
                " VALUES (@RunId, @Mode, @ChangeType, @DimName, @LineNo, @MemberName, @BeforeValue, @AfterValue, @Status, @Message, @UserName)"
            Dim p As New List(Of DbParamInfo) From {
                New DbParamInfo("@RunId", ctx.RunId),
                New DbParamInfo("@Mode", ctx.Mode),
                New DbParamInfo("@ChangeType", ctx.ChangeType),
                New DbParamInfo("@DimName", ctx.DimName),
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

        '------------------------------------------------------------------------------- identite (mode Ping)
        ' Une ligne "info" par propriete : l'outil affiche qui est connecte, sur quelle application, avec
        ' quels droits. Chaque lecture est protegee : si un appel BRApi differe dans votre version, la
        ' propriete est simplement absente et le Ping reste valide. Appels a confirmer a la compilation.
        Private Sub WriteIdentity(ByVal si As SessionInfo, ByVal ctx As RunContext)
            Dim info As New List(Of KeyValuePair(Of String, String))
            info.Add(New KeyValuePair(Of String, String)("UserName", si.UserName))
            info.Add(New KeyValuePair(Of String, String)("CanApply", APPLY_USERS.Contains(si.UserName, StringComparer.OrdinalIgnoreCase).ToString()))
            info.Add(New KeyValuePair(Of String, String)("RuleVersion", RULE_VERSION))
            TryAdd(info, "AppName", Function() si.AppToken.AppName)
            TryAdd(info, "FullName", Function() BRApi.Security.Admin.GetUser(si, si.UserName).User.Description)
            ' Volontairement absents : e-mail et groupes de securite. La table de journal est lisible par tous les
            ' utilisateurs de l'outil ; on n'y ecrit que ce qui sert a verifier la connexion.
            Dim lineNo As Integer = 1
            For Each kv In info
                InsertLog(si, ctx, lineNo, kv.Key, Nothing, kv.Value, "info", Nothing)
                lineNo += 1
            Next
        End Sub

        Private Sub TryAdd(ByVal info As List(Of KeyValuePair(Of String, String)), ByVal key As String, ByVal getter As Func(Of String))
            Try
                Dim v As String = getter()
                If Not String.IsNullOrWhiteSpace(v) Then info.Add(New KeyValuePair(Of String, String)(key, v))
            Catch
                ' propriete indisponible dans cette version : ignoree
            End Try
        End Sub

        Private Class RunContext
            Public RunId As String
            Public Mode As String
            Public ChangeType As String
            Public DimTypeName As String
            Public DimTypeId As Integer
            Public DimName As String
        End Class

    End Class

End Namespace
