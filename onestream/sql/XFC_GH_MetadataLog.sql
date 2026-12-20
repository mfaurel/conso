-- Table de journal cote OneStream (base APPLICATION).
-- Alimentee par la regle GH_MetadataSync, relue par GitHub via DataProvider/GetAdoDataSetForSqlCommand.
-- A creer une fois (par un administrateur, via un Dashboard Data Adapter SQL ou un BR utilitaire).
-- Prefixe XFC_ = convention OneStream pour les tables client.

IF OBJECT_ID('dbo.XFC_GH_MetadataLog', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.XFC_GH_MetadataLog (
        LogId        BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        RunId        NVARCHAR(64)   NOT NULL,   -- identifiant du run GitHub
        Mode         NVARCHAR(16)   NOT NULL,   -- Extract | DryRun | Apply
        ChangeType   NVARCHAR(32)   NOT NULL,
        DimName      NVARCHAR(100)  NOT NULL,
        LineNo       INT            NOT NULL,   -- ligne du fichier CSV source (0 pour Extract)
        MemberName   NVARCHAR(200)  NOT NULL,
        BeforeValue  NVARCHAR(1000) NULL,       -- valeur lue dans OneStream au moment du run
        AfterValue   NVARCHAR(1000) NULL,       -- valeur demandee (Extract : parent)
        Status       NVARCHAR(32)   NOT NULL,   -- would_update | updated | would_create | created | conflict | not_found | exists | error | snapshot
        Message      NVARCHAR(2000) NULL,
        UserName     NVARCHAR(200)  NOT NULL,   -- utilisateur technique OneStream (si.UserName)
        LoggedAt     DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_XFC_GH_MetadataLog_Run ON dbo.XFC_GH_MetadataLog (RunId, Mode);
END;

-- Purge conseillee des extracts (volumineux) apres 30 jours, journal DryRun/Apply conserve :
-- DELETE FROM dbo.XFC_GH_MetadataLog WHERE Mode = 'Extract' AND LoggedAt < DATEADD(day, -30, SYSUTCDATETIME());
