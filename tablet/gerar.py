"""Monta a versão de teste para tablet e celular (abre no navegador, instala como aplicativo).

Uso: python tablet/gerar.py <pasta de saída>
É o mesmo programa: as telas de web/ e o código de gelae/, rodando dentro do navegador pelo Pyodide.
"""
import io
import json
import os
import shutil
import sys
import zipfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, RAIZ)
from gelae import VERSAO  # noqa: E402


def ler(*partes):
    with io.open(os.path.join(RAIZ, *partes), encoding="utf-8") as f:
        return f.read()


def gravar(pasta, nome, texto):
    with io.open(os.path.join(pasta, nome), "w", encoding="utf-8", newline="\n") as f:
        f.write(texto)


def main(saida):
    os.makedirs(saida, exist_ok=True)
    web = os.path.join(RAIZ, "web")
    for nome in os.listdir(web):
        if nome != "index.html":
            shutil.copy2(os.path.join(web, nome), os.path.join(saida, nome))
    pagina = ler("web", "index.html")
    assert '<script src="base.js"></script>' in pagina and "</head>" in pagina
    pagina = pagina.replace("</head>", '<link rel="manifest" href="manifest.json">\n'
                            '<link rel="apple-touch-icon" href="icone-192.png">\n'
                            '<meta name="apple-mobile-web-app-capable" content="yes">\n'
                            '<meta name="mobile-web-app-capable" content="yes">\n'
                            '<meta name="apple-mobile-web-app-title" content="Gelaê">\n'
                            '</head>')
    pagina = pagina.replace('<script src="base.js"></script>',
                            '<script src="ponte.js"></script>\n<script src="base.js"></script>')
    gravar(saida, "index.html", pagina)
    gravar(saida, "ponte.js", ler("tablet", "ponte.js"))
    gravar(saida, "sw.js", ler("tablet", "sw.js").replace("__VERSAO__", VERSAO))
    gravar(saida, ".nojekyll", "")
    gravar(saida, "manifest.json", json.dumps({
        "name": "Gelaê", "short_name": "Gelaê", "start_url": "./", "scope": "./", "display": "standalone",
        "background_color": "#07303f", "theme_color": "#07303f", "lang": "pt-BR",
        "icons": [{"src": "icone-192.png", "sizes": "192x192", "type": "image/png"},
                  {"src": "icone-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}],
    }, ensure_ascii=False, indent=1))
    for nome in ("icone-192.png", "icone-512.png"):
        shutil.copy2(os.path.join(RAIZ, "tablet", nome), os.path.join(saida, nome))
    with zipfile.ZipFile(os.path.join(saida, "gelae.zip"), "w", zipfile.ZIP_DEFLATED) as z:
        for nome in sorted(os.listdir(os.path.join(RAIZ, "gelae"))):
            if nome.endswith(".py"):
                z.write(os.path.join(RAIZ, "gelae", nome), "gelae/" + nome)
        z.write(os.path.join(RAIZ, "tablet", "ponte.py"), "ponte.py")
    print("Versão de teste", VERSAO, "em", saida)


if __name__ == "__main__":
    main(sys.argv[1])
