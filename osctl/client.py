"""Client REST OneStream minimal.

Deux appels suffisent a tout le dispositif :
  * DataManagement/ExecuteSequence  -> lance la sequence DM qui execute la regle GH_MetadataSync
  * DataProvider/GetAdoDataSetForSqlCommand -> relit la table de journal XFC_GH_MetadataLog

Authentification (par ordre de priorite) :
  1. OS_PAT : Personal Access Token OneStream (OneStream IdentityServer) -> en-tete Bearer
  2. OAuth2 client_credentials (OS_TOKEN_URL, OS_CLIENT_ID, OS_CLIENT_SECRET, OS_SCOPE),
     par exemple une application Entra ID si votre instance est federee.

Jamais de cookie de session navigateur : un cookie est lie a une personne, expire sans
prevenir, et ne laisse pas de trace d'audit propre. Voir docs/architecture.html.

Les chemins et l'api-version dependent de la version OneStream : a verifier dans le
"REST API Implementation Guide" de votre release (config/settings.json).
"""

from __future__ import annotations

import os
import time

import requests


class OneStreamError(RuntimeError):
    pass


def _subst_pairs(values: dict[str, object]) -> str:
    """Serialise les variables de substitution au format 'Cle=Valeur, Cle2=Valeur2'.

    Le format ne supporte ni virgule ni '=' dans les valeurs : c'est pourquoi le contenu
    des changements est transmis en base64url (alphabet A-Z a-z 0-9 - _).
    """
    parts = []
    for k, v in values.items():
        s = str(v)
        if any(c in s for c in ",="):
            raise ValueError(f"Valeur de substitution interdite pour {k} (virgule ou '=').")
        parts.append(f"{k}={s}")
    return ", ".join(parts)


class OneStreamClient:
    def __init__(self, base_url: str, app_name: str, token_provider, api_version: str,
                 api_path: str = "/OneStreamApi", web_server_url: str | None = None,
                 timeout: int = 600, verify: bool | str = True):
        self.base_url = base_url.rstrip("/")
        self.app_name = app_name
        self.api_version = api_version
        self.api_path = api_path
        self.web_server_url = web_server_url or f"{self.base_url}/OneStreamWeb"
        self.timeout = timeout
        self.verify = verify
        self._token_provider = token_provider
        self.session = requests.Session()

    # ------------------------------------------------------------------ construction

    @classmethod
    def from_env(cls, settings: dict) -> "OneStreamClient":
        base = os.environ.get("OS_BASE_URL", "").strip()
        app = os.environ.get("OS_APP_NAME", "").strip()
        if not base or not app:
            raise OneStreamError("OS_BASE_URL et OS_APP_NAME sont obligatoires (secrets GitHub ou .env).")
        pat = os.environ.get("OS_PAT", "").strip()
        if pat:
            provider = lambda: pat  # noqa: E731
        elif os.environ.get("OS_CLIENT_ID"):
            provider = _OAuthClientCredentials(
                os.environ["OS_TOKEN_URL"], os.environ["OS_CLIENT_ID"],
                os.environ["OS_CLIENT_SECRET"], os.environ.get("OS_SCOPE", ""))
        else:
            raise OneStreamError("Aucune authentification : definir OS_PAT ou OS_CLIENT_ID/OS_CLIENT_SECRET/OS_TOKEN_URL.")
        ca = os.environ.get("OS_CA_BUNDLE")  # certificat d'entreprise eventuel
        return cls(
            base_url=base, app_name=app, token_provider=provider,
            api_version=os.environ.get("OS_API_VERSION") or settings["api_version"],
            api_path=settings.get("api_path", "/OneStreamApi"),
            web_server_url=os.environ.get("OS_WEB_SERVER_URL") or base + settings.get("web_server_path", "/OneStreamWeb"),
            verify=ca if ca else True,
        )

    # ------------------------------------------------------------------ HTTP

    def _post(self, endpoint: str, body: dict) -> object:
        url = f"{self.base_url}{self.api_path}/api/{endpoint}"
        last: Exception | None = None
        for attempt in range(1, 4):
            try:
                resp = self.session.post(
                    url, params={"api-version": self.api_version}, json=body, timeout=self.timeout,
                    verify=self.verify,
                    headers={"Authorization": f"Bearer {self._token_provider()}", "Accept": "application/json"},
                )
            except requests.RequestException as exc:  # reseau
                last = exc
            else:
                if resp.status_code in (429, 502, 503, 504):
                    last = OneStreamError(f"HTTP {resp.status_code} sur {endpoint}")
                elif resp.status_code == 401:
                    raise OneStreamError("HTTP 401 : jeton refuse (PAT expire ? mauvais scope ? utilisateur desactive ?).")
                elif resp.status_code == 403:
                    raise OneStreamError("HTTP 403 : droits insuffisants pour l'utilisateur technique.")
                elif resp.status_code >= 400:
                    raise OneStreamError(f"HTTP {resp.status_code} sur {endpoint} : {resp.text[:500]}")
                else:
                    try:
                        return resp.json()
                    except ValueError:
                        return resp.text
            time.sleep(5 * attempt)
        raise OneStreamError(f"Echec apres 3 tentatives sur {endpoint} : {last}")

    def _base_body(self) -> dict:
        return {"BaseWebServerUrl": self.web_server_url, "ApplicationName": self.app_name}

    # ------------------------------------------------------------------ API

    def execute_sequence(self, sequence_name: str, subst: dict[str, object]) -> object:
        body = self._base_body() | {
            "SequenceName": sequence_name,
            "CustomSubstVarsAsCommaSeparatedPairs": _subst_pairs(subst),
        }
        return self._post("DataManagement/ExecuteSequence", body)

    def sql_query(self, sql: str, db_location: str = "Application") -> list[dict]:
        body = self._base_body() | {"SqlQuery": sql, "DbLocation": db_location,
                                    "CustomSubstVarsAsCommaSeparatedPairs": ""}
        data = self._post("DataProvider/GetAdoDataSetForSqlCommand", body)
        return _first_table(data)


def _first_table(data: object) -> list[dict]:
    """Le DataSet est renvoye sous forme {"NomTable": [lignes]} : on prend la premiere table."""
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for v in data.values():
            if isinstance(v, list):
                return v
    return []


class _OAuthClientCredentials:
    def __init__(self, token_url, client_id, client_secret, scope):
        self.token_url, self.client_id, self.client_secret, self.scope = token_url, client_id, client_secret, scope
        self._token, self._exp = None, 0.0

    def __call__(self) -> str:
        if self._token and time.time() < self._exp - 60:
            return self._token
        resp = requests.post(self.token_url, timeout=60, data={
            "grant_type": "client_credentials", "client_id": self.client_id,
            "client_secret": self.client_secret, "scope": self.scope})
        if resp.status_code >= 400:
            raise OneStreamError(f"Obtention du jeton OAuth refusee : HTTP {resp.status_code}")
        payload = resp.json()
        self._token = payload["access_token"]
        self._exp = time.time() + int(payload.get("expires_in", 3600))
        return self._token
