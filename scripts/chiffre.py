#!/usr/bin/env python3
"""Chiffre / déchiffre les données privées de l'appli (AES-GCM, clé dérivée du code par PBKDF2-SHA256).

Le même format est lu par js/crypto.js (WebCrypto) dans le téléphone.

Code : variable d'environnement REPAS_CODE, sinon fichier ~/.config/repas-famille/code
(jamais dans le dépôt).

  python3 scripts/chiffre.py chiffre prive/donnees.json data/donnees.enc.json
  python3 scripts/chiffre.py dechiffre data/donnees.enc.json prive/donnees.json
"""
import base64
import json
import os
import sys

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ITER = 250_000
FICHIER_CODE = os.path.expanduser("~/.config/repas-famille/code")


def lire_code():
    code = os.environ.get("REPAS_CODE")
    if not code and os.path.exists(FICHIER_CODE):
        code = open(FICHIER_CODE, encoding="utf-8").read().strip()
    if not code:
        sys.exit("Pas de code : mets-le dans ~/.config/repas-famille/code ou dans REPAS_CODE.")
    return code


def _cle(code, sel, iterations=ITER):
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=sel, iterations=iterations)
    return kdf.derive(code.encode("utf-8"))


def chiffre(obj, code):
    sel, iv = os.urandom(16), os.urandom(12)
    clair = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ct = AESGCM(_cle(code, sel)).encrypt(iv, clair, None)
    b64 = lambda x: base64.b64encode(x).decode("ascii")
    return {"v": 1, "kdf": "PBKDF2-SHA256", "iter": ITER, "sel": b64(sel), "iv": b64(iv), "ct": b64(ct)}


def dechiffre(env, code):
    d = lambda k: base64.b64decode(env[k])
    clair = AESGCM(_cle(code, d("sel"), env.get("iter", ITER))).decrypt(d("iv"), d("ct"), None)
    return json.loads(clair)


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("chiffre", "dechiffre"):
        sys.exit(__doc__)
    sens, src, dst = sys.argv[1:]
    code = lire_code()
    obj = json.load(open(src, encoding="utf-8"))
    out = chiffre(obj, code) if sens == "chiffre" else dechiffre(obj, code)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=None if sens == "chiffre" else 1)
    print(f"{sens} : {src} → {dst}")


if __name__ == "__main__":
    main()
