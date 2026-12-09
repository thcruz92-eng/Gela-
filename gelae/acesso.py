"""Usuários, senha, sessão e trilha do que foi feito.

Dois perfis: 'dono' (tudo) e 'funcionario' (vende, recebe, dá entrada e contagem; não vê custo nem lucro,
não muda preço, não cancela venda paga). As sessões ficam só na memória: fechou o sistema, entra de novo.
"""
import hashlib
import hmac
import secrets
import threading
import time

from .banco import agora

PERFIS = {"dono": "Dono", "funcionario": "Funcionário"}
DURACAO_SESSAO = 16 * 3600
TENTATIVAS = 5
ESPERA = 5 * 60
_ITERACOES = 120_000


class Erro(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.msg = msg
        self.status = status


def gerar_senha(senha):
    sal = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(sal), _ITERACOES).hex()
    return f"pbkdf2${_ITERACOES}${sal}${h}"


def conferir_senha(senha, guardada):
    try:
        _, iteracoes, sal, h = guardada.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", senha.encode("utf-8"), bytes.fromhex(sal), int(iteracoes)).hex()
    except (ValueError, AttributeError):
        return False
    return hmac.compare_digest(calc, h)


def _validar_senha(senha, perfil):
    senha = str(senha or "")
    minimo = 6 if perfil == "dono" else 4
    if len(senha) < minimo:
        raise Erro(f"A senha precisa ter pelo menos {minimo} caracteres.")
    return senha


def _publico(u):
    return {"id": u["id"], "nome": u["nome"], "usuario": u["usuario"], "perfil": u["perfil"], "ativo": u["ativo"]}


class Sessoes:
    """Quem está logado (token -> usuário) e o bloqueio por senha errada."""

    def __init__(self):
        self.trava = threading.Lock()
        self.tokens = {}
        self.erros = {}

    def criar(self, usuario):
        token = secrets.token_urlsafe(32)
        with self.trava:
            self.tokens[token] = {"u": _publico(usuario), "expira": time.time() + DURACAO_SESSAO}
        return token

    def obter(self, token):
        if not token:
            return None
        with self.trava:
            s = self.tokens.get(token)
            if not s:
                return None
            if s["expira"] < time.time():
                del self.tokens[token]
                return None
            return s["u"]

    def encerrar(self, token):
        with self.trava:
            self.tokens.pop(token, None)

    def encerrar_usuario(self, uid):
        with self.trava:
            for t in [t for t, s in self.tokens.items() if s["u"]["id"] == uid]:
                del self.tokens[t]

    def bloqueado(self, chave):
        with self.trava:
            n, quando = self.erros.get(chave, (0, 0))
            if n >= TENTATIVAS and time.time() - quando < ESPERA:
                return int(ESPERA - (time.time() - quando))
            if n >= TENTATIVAS:
                self.erros.pop(chave, None)
            return 0

    def errou(self, chave):
        with self.trava:
            n, _ = self.erros.get(chave, (0, 0))
            self.erros[chave] = (n + 1, time.time())

    def acertou(self, chave):
        with self.trava:
            self.erros.pop(chave, None)


# ---------------------------------------------------------------- trilha

def registrar(db, u, acao, detalhe=None, venda_id=None):
    db.exec("INSERT INTO registro (data, usuario_id, usuario, acao, detalhe, venda_id) VALUES (?, ?, ?, ?, ?, ?)",
            agora(), u["id"] if u else None, u["nome"] if u else None, acao, detalhe, venda_id)


def listar_registro(db, q=None, d=None):
    q = q or {}
    sql, args = "SELECT * FROM registro WHERE 1 = 1", []
    if q.get("de"):
        sql += " AND date(data) >= ?"
        args.append(q["de"])
    if q.get("ate"):
        sql += " AND date(data) <= ?"
        args.append(q["ate"])
    if q.get("venda_id"):
        sql += " AND venda_id = ?"
        args.append(int(q["venda_id"]))
    return db.todos(sql + " ORDER BY id DESC LIMIT 500", *args)


# ---------------------------------------------------------------- usuários

def ha_usuarios(db):
    return bool(db.valor("SELECT COUNT(*) FROM usuarios"))


def nomes_para_entrar(db):
    """Lista curta para a tela de entrada (sem senha, só quem está ativo)."""
    return db.todos("SELECT id, nome, usuario, perfil FROM usuarios WHERE ativo = 1 ORDER BY perfil, nome")


def primeiro_acesso(db, d):
    d = d or {}
    with db.transacao():
        if ha_usuarios(db):
            raise Erro("O sistema já tem dono cadastrado. Entre com o seu usuário.", 409)
        u = _salvar(db, None, {**d, "perfil": "dono", "ativo": True})
        if d.get("nome_loja"):
            db.exec("UPDATE config SET valor = ? WHERE chave = 'nome_loja'", str(d["nome_loja"]).strip())
        registrar(db, u, "primeiro acesso", "conta do dono criada")
    return u


def entrar(db, sessoes, d):
    d = d or {}
    usuario = str(d.get("usuario") or "").strip()
    chave = usuario.lower()
    falta = sessoes.bloqueado(chave)
    if falta:
        raise Erro(f"Muitas tentativas erradas. Espere {falta // 60 + 1} minuto(s) e tente de novo.", 429)
    u = db.um("SELECT * FROM usuarios WHERE usuario = ? AND ativo = 1", usuario)
    if not u or not conferir_senha(str(d.get("senha") or ""), u["senha"]):
        sessoes.errou(chave)
        raise Erro("Usuário ou senha incorretos.", 401)
    sessoes.acertou(chave)
    registrar(db, u, "entrou")
    return _publico(u), sessoes.criar(u)


def listar_usuarios(db, q=None, d=None):
    return [_publico(u) for u in db.todos("SELECT * FROM usuarios ORDER BY ativo DESC, perfil, nome")]


def _salvar(db, uid, d):
    nome = str(d.get("nome") or "").strip()
    usuario = str(d.get("usuario") or "").strip().lower().replace(" ", "")
    perfil = d.get("perfil") or "funcionario"
    if not nome:
        raise Erro("Informe o nome da pessoa.")
    if not usuario:
        raise Erro("Informe o usuário (uma palavra, sem espaço).")
    if perfil not in PERFIS:
        raise Erro("Perfil inválido.")
    if db.um("SELECT 1 FROM usuarios WHERE usuario = ? AND id != ?", usuario, uid or 0):
        raise Erro(f"Já existe o usuário “{usuario}”.")
    ativo = 1 if d.get("ativo", True) else 0
    if uid:
        atual = db.um("SELECT * FROM usuarios WHERE id = ?", uid)
        if not atual:
            raise Erro("Usuário não encontrado.", 404)
        if atual["perfil"] == "dono" and (perfil != "dono" or not ativo):
            if db.valor("SELECT COUNT(*) FROM usuarios WHERE perfil = 'dono' AND ativo = 1 AND id != ?", uid) == 0:
                raise Erro("Precisa existir pelo menos um dono com acesso liberado.")
        db.exec("UPDATE usuarios SET nome = ?, usuario = ?, perfil = ?, ativo = ? WHERE id = ?",
                nome, usuario, perfil, ativo, uid)
        if d.get("senha"):
            db.exec("UPDATE usuarios SET senha = ? WHERE id = ?", gerar_senha(_validar_senha(d["senha"], perfil)), uid)
    else:
        senha = gerar_senha(_validar_senha(d.get("senha"), perfil))
        uid = db.exec("INSERT INTO usuarios (nome, usuario, senha, perfil, ativo, criado_em) VALUES (?, ?, ?, ?, ?, ?)",
                      nome, usuario, senha, perfil, ativo, agora()).lastrowid
    return _publico(db.um("SELECT * FROM usuarios WHERE id = ?", uid))


def salvar_usuario(db, uid=None, q=None, d=None, u=None, sessoes=None):
    with db.transacao():
        r = _salvar(db, uid, d or {})
        registrar(db, u, "usuário salvo", f"{r['nome']} ({PERFIS[r['perfil']]})" + ("" if r["ativo"] else " - acesso desligado"))
    if sessoes and uid and (not r["ativo"] or (d or {}).get("senha")):
        sessoes.encerrar_usuario(uid)
    return r


def trocar_minha_senha(db, q=None, d=None, u=None):
    d = d or {}
    atual = db.um("SELECT * FROM usuarios WHERE id = ?", u["id"] if u else 0)
    if not atual or not conferir_senha(str(d.get("atual") or ""), atual["senha"]):
        raise Erro("A senha atual não confere.")
    db.exec("UPDATE usuarios SET senha = ? WHERE id = ?",
            gerar_senha(_validar_senha(d.get("nova"), atual["perfil"])), atual["id"])
    return {"ok": True}
