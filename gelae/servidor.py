"""Servidor HTTP local: entrega a tela (pasta web/) e a API JSON em /api/."""
import inspect
import json
import mimetypes
import os
import re
import sqlite3
import sys
import tempfile
import threading
import traceback
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

from . import VERSAO, acesso, api, clientes, gestao, impressao
from .banco import MIGRACOES, agora

R = re.compile
DONO = "dono"
# (método, caminho, função, quem pode). None = qualquer pessoa logada; DONO = só o dono.
ROTAS = [
    ("GET", R(r"/api/painel"), api.painel, None),
    ("GET", R(r"/api/config"), api.obter_config, None),
    ("PUT", R(r"/api/config"), api.salvar_config, DONO),

    ("GET", R(r"/api/usuarios"), acesso.listar_usuarios, DONO),
    ("POST", R(r"/api/usuarios"), acesso.salvar_usuario, DONO),
    ("PUT", R(r"/api/usuarios/(\d+)"), acesso.salvar_usuario, DONO),
    ("POST", R(r"/api/minha-senha"), acesso.trocar_minha_senha, None),
    ("GET", R(r"/api/registro"), acesso.listar_registro, DONO),

    ("GET", R(r"/api/categorias"), api.listar_categorias, None),
    ("PUT", R(r"/api/categorias/(\d+)/margem"), gestao.salvar_margem_categoria, DONO),
    ("GET", R(r"/api/produtos"), api.listar_produtos, None),
    ("POST", R(r"/api/produtos"), api.salvar_produto, DONO),
    ("GET", R(r"/api/produtos/(\d+)"), api.obter_produto, None),
    ("PUT", R(r"/api/produtos/(\d+)"), api.salvar_produto, DONO),

    ("POST", R(r"/api/estoque/entrada"), api.entrada_estoque, None),
    ("POST", R(r"/api/estoque/ajuste"), api.ajuste_estoque, None),
    ("GET", R(r"/api/estoque/movimentos"), api.listar_movimentos, None),
    ("GET", R(r"/api/estoque/comprar"), gestao.sugestao_compras, None),
    ("GET", R(r"/api/estoque/vencendo"), gestao.vencendo, None),
    ("GET", R(r"/api/compras"), api.listar_compras, DONO),

    ("GET", R(r"/api/vendas"), api.listar_vendas, None),
    ("POST", R(r"/api/vendas"), api.criar_venda, None),
    ("GET", R(r"/api/vendas/(\d+)"), api.obter_venda, None),
    ("PUT", R(r"/api/vendas/(\d+)"), api.atualizar_venda, None),
    ("POST", R(r"/api/vendas/(\d+)/itens"), api.adicionar_item, None),
    ("PUT", R(r"/api/vendas/(\d+)/itens/(\d+)"), api.alterar_item, None),
    ("DELETE", R(r"/api/vendas/(\d+)/itens/(\d+)"), api.remover_item, None),
    ("POST", R(r"/api/vendas/(\d+)/transferir"), api.transferir_itens, None),
    ("POST", R(r"/api/vendas/(\d+)/pagamentos"), api.pagar, None),
    ("DELETE", R(r"/api/vendas/(\d+)/pagamentos/(\d+)"), api.desfazer_pagamento, None),
    ("POST", R(r"/api/vendas/(\d+)/fechar"), api.fechar_venda, None),
    ("POST", R(r"/api/vendas/(\d+)/cancelar"), api.cancelar_venda, None),
    ("PUT", R(r"/api/vendas/(\d+)/entrega"), clientes.atualizar_entrega, None),
    ("GET", R(r"/api/entregas"), clientes.listar_entregas, None),

    ("GET", R(r"/api/clientes"), clientes.listar_clientes, None),
    ("POST", R(r"/api/clientes"), clientes.salvar_cliente, None),
    ("GET", R(r"/api/clientes/(\d+)"), clientes.obter_cliente, None),
    ("PUT", R(r"/api/clientes/(\d+)"), clientes.salvar_cliente, None),
    ("DELETE", R(r"/api/clientes/(\d+)"), clientes.remover_cliente, DONO),
    ("POST", R(r"/api/clientes/(\d+)/receber"), clientes.receber_fiado, None),
    ("DELETE", R(r"/api/recebimentos/(\d+)"), clientes.estornar_recebimento, DONO),
    ("GET", R(r"/api/bairros"), clientes.listar_bairros, None),
    ("POST", R(r"/api/bairros"), clientes.salvar_bairro, DONO),
    ("PUT", R(r"/api/bairros/(\d+)"), clientes.salvar_bairro, DONO),
    ("DELETE", R(r"/api/bairros/(\d+)"), clientes.remover_bairro, DONO),
    ("GET", R(r"/api/vasilhames"), clientes.listar_vasilhames, None),
    ("POST", R(r"/api/vasilhames"), clientes.salvar_vasilhame, DONO),
    ("PUT", R(r"/api/vasilhames/(\d+)"), clientes.salvar_vasilhame, DONO),
    ("DELETE", R(r"/api/vasilhames/(\d+)"), clientes.remover_vasilhame, DONO),
    ("POST", R(r"/api/cascos"), clientes.mover_cascos, None),
    ("GET", R(r"/api/cascos"), clientes.cascos_na_rua, None),

    ("GET", R(r"/api/caixa"), api.obter_caixa, None),
    ("POST", R(r"/api/caixa/abrir"), api.abrir_caixa, None),
    ("POST", R(r"/api/caixa/movimento"), api.movimento_caixa, None),
    ("POST", R(r"/api/caixa/fechar"), api.fechar_caixa, None),
    ("GET", R(r"/api/caixas"), api.listar_caixas, DONO),
    ("GET", R(r"/api/caixas/(\d+)"), api.obter_resumo_caixa, DONO),

    ("GET", R(r"/api/despesas"), api.listar_despesas, DONO),
    ("POST", R(r"/api/despesas"), api.criar_despesa, None),
    ("DELETE", R(r"/api/despesas/(\d+)"), api.remover_despesa, DONO),
    ("GET", R(r"/api/custos-fixos"), api.listar_custos_fixos, DONO),
    ("POST", R(r"/api/custos-fixos"), api.salvar_custo_fixo, DONO),
    ("PUT", R(r"/api/custos-fixos/(\d+)"), api.salvar_custo_fixo, DONO),
    ("DELETE", R(r"/api/custos-fixos/(\d+)"), api.remover_custo_fixo, DONO),
    ("GET", R(r"/api/contas"), gestao.listar_contas, DONO),
    ("POST", R(r"/api/contas"), gestao.salvar_conta, DONO),
    ("PUT", R(r"/api/contas/(\d+)"), gestao.salvar_conta, DONO),
    ("POST", R(r"/api/contas/(\d+)/pagar"), gestao.pagar_conta, DONO),
    ("DELETE", R(r"/api/contas/(\d+)"), gestao.remover_conta, DONO),

    ("GET", R(r"/api/precos"), gestao.tabela_precos, DONO),
    ("POST", R(r"/api/precos/aplicar"), gestao.aplicar_precos, DONO),
    ("GET", R(r"/api/canais"), gestao.listar_canais, None),
    ("POST", R(r"/api/canais"), gestao.salvar_canal, DONO),
    ("PUT", R(r"/api/canais/(\d+)"), gestao.salvar_canal, DONO),
    ("DELETE", R(r"/api/canais/(\d+)"), gestao.remover_canal, DONO),

    ("GET", R(r"/api/relatorio"), api.relatorio, DONO),
]
_ARGS = {f: set(inspect.signature(f).parameters) for _, _, f, _ in ROTAS}

# O funcionário não vê custo: estes campos saem de qualquer resposta para ele.
CAMPOS_DO_DONO = {"custo", "custo_unit", "custo_total"}
LIMITE_JSON = 2 * 1024 * 1024
LIMITE_COPIA = 300 * 1024 * 1024
COOKIE = "gelae_s"


def esconder_do_funcionario(dado):
    if isinstance(dado, dict):
        return {k: esconder_do_funcionario(v) for k, v in dado.items() if k not in CAMPOS_DO_DONO}
    if isinstance(dado, list):
        return [esconder_do_funcionario(x) for x in dado]
    return dado


def pasta_web():
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(base, "web")


class Tratador(BaseHTTPRequestHandler):
    server_version = "Gelae"
    protocol_version = "HTTP/1.1"

    def log_message(self, formato, *args):
        pass

    def do_GET(self):
        self._tratar("GET")

    def do_POST(self):
        self._tratar("POST")

    def do_PUT(self):
        self._tratar("PUT")

    def do_DELETE(self):
        self._tratar("DELETE")

    # ------------------------------------------------------------
    def _tratar(self, metodo):
        url = urlsplit(self.path)
        caminho = url.path
        self._cookie_novo = None
        if not self._host_valido():
            return self._recusar(403, "Acesso negado")
        try:
            if caminho.startswith("/api/"):
                return self._api(metodo, caminho, {k: v[0] for k, v in parse_qs(url.query).items()})
            if metodo != "GET":
                return self._recusar(405, "Método não permitido")
            m = re.fullmatch(r"/imprimir/(venda|caixa|entrega)/(\d+)", caminho)
            if m:
                if not self._usuario():
                    return self._enviar(401, "Entre no sistema para imprimir.".encode("utf-8"), "text/plain; charset=utf-8")
                gerar = {"venda": impressao.cupom_venda, "caixa": impressao.cupom_caixa,
                         "entrega": impressao.cupom_entrega}[m.group(1)]
                return self._enviar(200, gerar(self.server.db, int(m.group(2))).encode("utf-8"),
                                    "text/html; charset=utf-8")
            if caminho == "/backup":
                u = self._usuario()
                if not u or not api.eh_dono(u):
                    return self._enviar(403, "Só o dono baixa a cópia dos dados.".encode("utf-8"),
                                        "text/plain; charset=utf-8")
                return self._backup(u)
            return self._estatico(caminho)
        except acesso.Erro as e:
            return self._json({"erro": e.msg}, e.status)
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            return self._json({"erro": f"Erro interno: {e}"}, 500)

    def _host_valido(self):
        # Só aceita o próprio computador (evita que um site aberto no navegador mexa nos dados).
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def _token(self):
        bruto = self.headers.get("Cookie")
        if not bruto:
            return None
        try:
            c = SimpleCookie(bruto)
        except Exception:  # noqa: BLE001
            return None
        return c[COOKIE].value if COOKIE in c else None

    def _usuario(self):
        return self.server.sessoes.obter(self._token())

    def _recusar(self, status, msg):
        # O corpo pode não ter sido lido: fecha a conexão para não embaralhar o próximo pedido.
        self.close_connection = True
        return self._json({"erro": msg}, status)

    def _ler_json(self):
        tamanho = int(self.headers.get("Content-Length") or 0)
        if tamanho > LIMITE_JSON:
            raise acesso.Erro("Dados grandes demais.", 413)
        if not tamanho:
            return {}
        try:
            corpo = json.loads(self.rfile.read(tamanho).decode("utf-8"))
        except ValueError:
            raise acesso.Erro("Dados inválidos.", 400)
        return corpo if isinstance(corpo, dict) else {}

    def _api(self, metodo, caminho, consulta):
        db, sessoes = self.server.db, self.server.sessoes
        if metodo != "GET" and self.headers.get("X-Gelae") != "1":
            return self._recusar(403, "Requisição recusada")
        u = self._usuario()

        # ---- entrada no sistema (sem estar logado)
        if caminho == "/api/sessao" and metodo == "GET":
            return self._json({"usuario": u, "primeiro_acesso": not acesso.ha_usuarios(db), "versao": VERSAO,
                               "loja": api.cfg(db, "nome_loja"),
                               "usuarios": [] if u else acesso.nomes_para_entrar(db)})
        if caminho == "/api/primeiro-acesso" and metodo == "POST":
            novo = acesso.primeiro_acesso(db, self._ler_json())
            self._cookie_novo = sessoes.criar(novo)
            return self._json({"usuario": novo})
        if caminho == "/api/entrar" and metodo == "POST":
            usuario, token = acesso.entrar(db, sessoes, self._ler_json())
            self._cookie_novo = token
            return self._json({"usuario": usuario})
        if caminho == "/api/sair-sessao" and metodo == "POST":
            self._ler_json()
            sessoes.encerrar(self._token())
            self._cookie_novo = ""
            return self._json({"ok": True})

        if not u:
            return self._recusar(401, "Entre com seu usuário e senha.")

        # ---- rotas especiais
        if caminho == "/api/restaurar" and metodo == "POST":
            api.so_dono(u, "restaurar uma cópia")
            return self._json(self._restaurar(u))
        corpo = self._ler_json() if metodo in ("POST", "PUT") else {}
        if caminho == "/api/sair" and metodo == "POST":
            self._json({"ok": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return None
        if caminho == "/api/copia" and metodo == "POST":
            api.so_dono(u, "fazer a cópia dos dados")
            return self._json(self._copia_pasta(u, corpo))

        for m, rx, funcao, quem in ROTAS:
            if m != metodo:
                continue
            achou = rx.fullmatch(caminho)
            if achou:
                if quem == DONO:
                    api.so_dono(u, "acessar esta parte do sistema")
                extras = {}
                if "u" in _ARGS[funcao]:
                    extras["u"] = u
                if "sessoes" in _ARGS[funcao]:
                    extras["sessoes"] = sessoes
                ids = [int(g) for g in achou.groups()]
                r = funcao(db, *ids, q=consulta, d=corpo, **extras)
                return self._json(r if api.eh_dono(u) else esconder_do_funcionario(r))
        return self._json({"erro": "Rota não encontrada"}, 404)

    def _estatico(self, caminho):
        raiz = os.path.realpath(pasta_web())
        nome = "index.html" if caminho in ("/", "") else caminho.lstrip("/")
        arquivo = os.path.realpath(os.path.join(raiz, nome))
        if not arquivo.startswith(raiz + os.sep) or not os.path.isfile(arquivo):
            return self._enviar(404, b"Nao encontrado", "text/plain; charset=utf-8")
        tipo = mimetypes.guess_type(arquivo)[0] or "application/octet-stream"
        if arquivo.endswith(".js"):
            tipo = "application/javascript"
        if tipo.startswith("text/") or tipo in ("application/javascript", "application/json"):
            tipo += "; charset=utf-8"
        with open(arquivo, "rb") as f:
            return self._enviar(200, f.read(), tipo)

    def _backup(self, u):
        fd, temp = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        try:
            self.server.db.copiar_para(temp)
            with open(temp, "rb") as f:
                dados = f.read()
        finally:
            os.remove(temp)
        acesso.registrar(self.server.db, u, "cópia dos dados baixada")
        nome = "gelae-copia-" + agora().replace(":", "").replace(" ", "-") + ".db"
        return self._enviar(200, dados, "application/octet-stream",
                            {"Content-Disposition": f'attachment; filename="{nome}"'})

    def _copia_pasta(self, u, corpo):
        """Grava uma cópia na pasta escolhida em Ajustes (pen drive, outra unidade)."""
        pasta = str(corpo.get("pasta") or api.cfg(self.server.db, "pasta_copia") or "").strip()
        if not pasta:
            raise acesso.Erro("Informe em Ajustes a pasta da segunda cópia (ex.: E:\\Gelae).")
        try:
            nome = self.server.db.copiar_para_pasta(pasta)
        except (OSError, sqlite3.Error) as e:
            raise acesso.Erro(f"Não consegui gravar em {pasta}. O pen drive está conectado? ({e})")
        acesso.registrar(self.server.db, u, "cópia dos dados gravada", nome)
        return {"arquivo": nome}

    def _restaurar(self, u):
        """Recebe um arquivo de cópia, confere e deixa pronto: a troca acontece na próxima abertura do sistema."""
        tamanho = int(self.headers.get("Content-Length") or 0)
        if not tamanho or tamanho > LIMITE_COPIA:
            self.close_connection = True
            raise acesso.Erro("Arquivo vazio ou grande demais.")
        dados = self.rfile.read(tamanho)
        pasta = os.path.dirname(os.path.abspath(self.server.db.caminho))
        temp = os.path.join(pasta, "restaurar.tmp")
        with open(temp, "wb") as f:
            f.write(dados)
        try:
            con = sqlite3.connect(temp)
            try:
                ok = con.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
                versao = con.execute("PRAGMA user_version").fetchone()[0]
                vendas = con.execute("SELECT COUNT(*) FROM vendas").fetchone()[0]
                produtos = con.execute("SELECT COUNT(*) FROM produtos").fetchone()[0]
            finally:
                con.close()
        except sqlite3.Error:
            os.remove(temp)
            raise acesso.Erro("Este arquivo não é uma cópia do Gelaê.")
        if not ok or versao < 1:
            os.remove(temp)
            raise acesso.Erro("A cópia está danificada. Tente outra mais antiga.")
        if versao > len(MIGRACOES):
            os.remove(temp)
            raise acesso.Erro("Esta cópia é de uma versão mais nova do Gelaê. Atualize o programa antes.")
        os.replace(temp, os.path.join(pasta, "restaurar.db"))
        acesso.registrar(self.server.db, u, "cópia enviada para restaurar", f"{vendas} vendas, {produtos} produtos")
        return {"ok": True, "vendas": vendas, "produtos": produtos}

    def _json(self, dados, status=200):
        return self._enviar(status, json.dumps(dados, ensure_ascii=False).encode("utf-8"),
                            "application/json; charset=utf-8")

    def _enviar(self, status, corpo, tipo, extras=None):
        self.send_response(status)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if getattr(self, "_cookie_novo", None) is not None:
            validade = "" if self._cookie_novo else "; Max-Age=0"
            self.send_header("Set-Cookie", f"{COOKIE}={self._cookie_novo}; Path=/; HttpOnly; SameSite=Strict{validade}")
        if self.close_connection:
            self.send_header("Connection", "close")
        for k, v in (extras or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corpo)


def criar_servidor(db, porta, endereco="127.0.0.1"):
    srv = ThreadingHTTPServer((endereco, porta), Tratador)
    srv.daemon_threads = True
    srv.db = db
    srv.sessoes = acesso.Sessoes()
    return srv
