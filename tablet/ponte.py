"""Ponte da versão de teste (tablet): roda o servidor de verdade dentro do navegador, sem rede.

Cada pedido da tela vira uma chamada ao mesmo Tratador do programa instalado, com a resposta lida de um buffer.
"""
import io
import os
import types

from gelae import acesso
from gelae.banco import Banco
from gelae.servidor import Tratador

os.makedirs("/dados", exist_ok=True)
_srv = types.SimpleNamespace(db=Banco("/dados/gelae.db"), sessoes=acesso.Sessoes(), shutdown=lambda: None)


class _Cabecalhos(dict):
    def get(self, chave, padrao=None):
        return dict.get(self, chave.lower(), padrao)


def pedir(metodo, caminho, corpo, cookie, tipo):
    t = Tratador.__new__(Tratador)
    t.server = _srv
    t.path = caminho
    t.command = metodo
    t.requestline = metodo + " " + caminho
    t.request_version = "HTTP/1.1"
    t.client_address = ("127.0.0.1", 0)
    t.close_connection = False
    cab = _Cabecalhos({"host": "localhost", "x-gelae": "1", "content-length": str(len(corpo))})
    if cookie:
        cab["cookie"] = cookie
    if tipo:
        cab["content-type"] = tipo
    t.headers = cab
    t.rfile = io.BytesIO(bytes(corpo))
    t.wfile = io.BytesIO()
    t._tratar(metodo)
    bruto = t.wfile.getvalue()
    topo, _, resto = bruto.partition(b"\r\n\r\n")
    linhas = topo.decode("latin-1").split("\r\n")
    status = int(linhas[0].split(" ")[1])
    cabs = {}
    for linha in linhas[1:]:
        k, _, v = linha.partition(":")
        cabs[k.strip().lower()] = v.strip()
    return status, cabs, resto
