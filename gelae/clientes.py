"""Clientes, fiado (contas a receber), cascos emprestados, bairros e entregas."""
from . import api
from .acesso import Erro, registrar
from .api import FORMAS, FORMAS_CAIXA, _brl, _centavos, _qtd, _texto, _uid, eh_dono
from .banco import agora, normalizar


# ---------------------------------------------------------------- bairros

def listar_bairros(db, q=None, d=None):
    return db.todos("SELECT * FROM bairros WHERE ativo = 1 ORDER BY nome")


def salvar_bairro(db, bid=None, q=None, d=None, u=None):
    d = d or {}
    nome = _texto(d.get("nome"))
    if not nome:
        raise Erro("Informe o nome do bairro.")
    taxa = _centavos(d.get("taxa"), "a taxa de entrega", obrigatorio=False)
    with db.transacao():
        outro = db.um("SELECT id FROM bairros WHERE nome = ? AND id != ?", nome, bid or 0)
        if outro:
            # Bairro apagado antes volta com a taxa nova.
            db.exec("UPDATE bairros SET taxa = ?, ativo = 1 WHERE id = ?", taxa, outro["id"])
            if bid:
                db.exec("UPDATE bairros SET ativo = 0 WHERE id = ?", bid)
            bid = outro["id"]
        elif bid:
            db.exec("UPDATE bairros SET nome = ?, taxa = ? WHERE id = ?", nome, taxa, bid)
        else:
            bid = db.exec("INSERT INTO bairros (nome, taxa) VALUES (?, ?)", nome, taxa).lastrowid
    return db.um("SELECT * FROM bairros WHERE id = ?", bid)


def remover_bairro(db, bid, q=None, d=None, u=None):
    db.exec("UPDATE bairros SET ativo = 0 WHERE id = ?", bid)
    return {"ok": True}


# ---------------------------------------------------------------- clientes e fiado

def _saldos_cascos(db, cliente_id=None):
    sql = ("SELECT m.cliente_id, m.vasilhame_id, vs.nome, vs.valor, SUM(m.quantidade) AS saldo "
           "FROM vasilhame_movimentos m JOIN vasilhames vs ON vs.id = m.vasilhame_id ")
    args = []
    if cliente_id:
        sql += "WHERE m.cliente_id = ? "
        args.append(cliente_id)
    sql += "GROUP BY m.cliente_id, m.vasilhame_id HAVING ABS(SUM(m.quantidade)) > 0.0005 ORDER BY vs.nome"
    return db.todos(sql, *args)


def listar_clientes(db, q=None, d=None):
    q = q or {}
    sql = """SELECT c.*, b.nome AS bairro,
                    COALESCE((SELECT SUM(p.valor) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
                              WHERE p.cliente_id = c.id AND p.forma = 'fiado' AND p.estornado = 0
                                AND v.status != 'cancelada'), 0)
                  - COALESCE((SELECT SUM(r.valor) FROM recebimentos_fiado r
                              WHERE r.cliente_id = c.id AND r.estornado = 0), 0) AS devendo,
                    (SELECT MIN(p.data) FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
                     WHERE p.cliente_id = c.id AND p.forma = 'fiado' AND p.estornado = 0
                       AND v.status != 'cancelada') AS fiado_desde,
                    COALESCE((SELECT SUM(m.quantidade) FROM vasilhame_movimentos m WHERE m.cliente_id = c.id), 0) AS cascos
             FROM clientes c LEFT JOIN bairros b ON b.id = c.bairro_id WHERE c.ativo = 1"""
    args = []
    for palavra in normalizar(q.get("busca", "")).split():
        sql += " AND (norm(c.nome) LIKE ? OR c.telefone LIKE ?)"
        args += [f"%{palavra}%", f"%{palavra}%"]
    if q.get("devendo"):
        sql = f"SELECT * FROM ({sql}) WHERE devendo > 0 OR cascos > 0"
    return db.todos(sql + " ORDER BY nome COLLATE NOCASE LIMIT 1000", *args)


def obter_cliente(db, cid, q=None, d=None):
    c = db.um("SELECT c.*, b.nome AS bairro FROM clientes c LEFT JOIN bairros b ON b.id = c.bairro_id WHERE c.id = ?", cid)
    if not c:
        raise Erro("Cliente não encontrado.", 404)
    c["devendo"] = api.saldo_fiado(db, cid)
    c["cascos"] = _saldos_cascos(db, cid)
    compras = db.todos("SELECT p.data, 'fiado' AS tipo, p.valor, p.venda_id, v.nome AS descricao, NULL AS forma "
                       "FROM pagamentos p JOIN vendas v ON v.id = p.venda_id "
                       "WHERE p.cliente_id = ? AND p.forma = 'fiado' AND p.estornado = 0 AND v.status != 'cancelada'", cid)
    pagos = db.todos("SELECT data, 'recebido' AS tipo, valor, NULL AS venda_id, NULL AS descricao, forma, id "
                     "FROM recebimentos_fiado WHERE cliente_id = ? AND estornado = 0", cid)
    c["extrato"] = sorted(compras + pagos, key=lambda x: x["data"], reverse=True)[:200]
    c["compras"] = db.todos("SELECT id, nome, tipo, status, fechada_em, aberta_em, total FROM v_vendas "
                            "WHERE cliente_id = ? AND status != 'cancelada' ORDER BY id DESC LIMIT 30", cid)
    return c


def salvar_cliente(db, cid=None, q=None, d=None, u=None):
    d = d or {}
    nome = _texto(d.get("nome"))
    if not nome:
        raise Erro("Informe o nome do cliente.")
    with db.transacao():
        if db.um("SELECT 1 FROM clientes WHERE norm(nome) = ? AND ativo = 1 AND id != ?", normalizar(nome), cid or 0):
            raise Erro(f"Já existe um cliente chamado “{nome}”. Use um nome que diferencie (ex.: João da oficina).")
        limite = _centavos(d.get("limite_fiado"), "o limite de fiado", obrigatorio=False)
        campos = [nome, _texto(d.get("telefone")), _texto(d.get("endereco")),
                  int(d["bairro_id"]) if d.get("bairro_id") else None, limite, _texto(d.get("observacao"))]
        if cid:
            antes = db.um("SELECT * FROM clientes WHERE id = ?", cid)
            if not antes:
                raise Erro("Cliente não encontrado.", 404)
            if antes["limite_fiado"] != limite:
                api.so_dono(u, "mudar o limite de fiado")
                registrar(db, u, "limite de fiado", f"{nome}: {_brl(antes['limite_fiado'])} → {_brl(limite)}")
            db.exec("UPDATE clientes SET nome = ?, telefone = ?, endereco = ?, bairro_id = ?, limite_fiado = ?, "
                    "observacao = ? WHERE id = ?", *campos, cid)
        else:
            if limite and not eh_dono(u):
                api.so_dono(u, "definir limite de fiado")
            cid = db.exec("INSERT INTO clientes (nome, telefone, endereco, bairro_id, limite_fiado, observacao, criado_em) "
                          "VALUES (?, ?, ?, ?, ?, ?, ?)", *campos, agora()).lastrowid
    return obter_cliente(db, cid)


def remover_cliente(db, cid, q=None, d=None, u=None):
    c = obter_cliente(db, cid)
    if c["devendo"] > 0:
        raise Erro(f"{c['nome']} ainda deve {_brl(c['devendo'])} no fiado.")
    if c["cascos"]:
        raise Erro(f"{c['nome']} ainda está com cascos emprestados.")
    db.exec("UPDATE clientes SET ativo = 0 WHERE id = ?", cid)
    return {"ok": True}


def receber_fiado(db, cid, q=None, d=None, u=None):
    """Cliente pagando o que devia. O dinheiro entra no caixa de hoje, na forma em que ele pagou."""
    d = d or {}
    forma = d.get("forma")
    if forma not in FORMAS_CAIXA:
        raise Erro("Escolha como o cliente pagou.")
    valor = _centavos(d.get("valor"), "o valor")
    if not valor:
        raise Erro("O valor precisa ser maior que zero.")
    with db.transacao():
        c = obter_cliente(db, cid)
        if valor > c["devendo"]:
            raise Erro(f"{c['nome']} deve {_brl(c['devendo'])}. O valor recebido não pode ser maior.")
        caixa = api.caixa_aberto(db)
        if not caixa:
            raise Erro("Abra o caixa antes de receber.", 409)
        db.exec("INSERT INTO recebimentos_fiado (cliente_id, caixa_id, data, forma, valor, taxa, usuario_id) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)", cid, caixa["id"], agora(), forma, valor,
                api._taxa(db, forma, valor), _uid(u))
        registrar(db, u, "fiado recebido", f"{c['nome']}: {_brl(valor)} em {FORMAS[forma]}")
    return obter_cliente(db, cid)


def estornar_recebimento(db, rid, q=None, d=None, u=None):
    with db.transacao():
        r = db.um("SELECT r.*, c.fechado_em, cl.nome FROM recebimentos_fiado r LEFT JOIN caixas c ON c.id = r.caixa_id "
                  "JOIN clientes cl ON cl.id = r.cliente_id WHERE r.id = ? AND r.estornado = 0", rid)
        if not r:
            raise Erro("Recebimento não encontrado.", 404)
        if r["fechado_em"]:
            raise Erro("Este recebimento entrou num caixa já fechado e não pode ser desfeito.")
        db.exec("UPDATE recebimentos_fiado SET estornado = 1 WHERE id = ?", rid)
        registrar(db, u, "recebimento de fiado desfeito", f"{r['nome']}: {_brl(r['valor'])}")
    return obter_cliente(db, r["cliente_id"])


# ---------------------------------------------------------------- cascos (vasilhames)

def listar_vasilhames(db, q=None, d=None):
    return db.todos("SELECT vs.*, COALESCE((SELECT SUM(m.quantidade) FROM vasilhame_movimentos m "
                    "WHERE m.vasilhame_id = vs.id), 0) AS na_rua FROM vasilhames vs WHERE vs.ativo = 1 ORDER BY vs.nome")


def salvar_vasilhame(db, vsid=None, q=None, d=None, u=None):
    d = d or {}
    nome = _texto(d.get("nome"))
    if not nome:
        raise Erro("Informe o nome do casco (ex.: Garrafa 600 ml, Engradado, Garrafão 20 L).")
    valor = _centavos(d.get("valor"), "o valor do casco", obrigatorio=False)
    with db.transacao():
        outro = db.um("SELECT id FROM vasilhames WHERE nome = ? AND id != ?", nome, vsid or 0)
        if outro and not vsid:
            db.exec("UPDATE vasilhames SET valor = ?, ativo = 1 WHERE id = ?", valor, outro["id"])
            vsid = outro["id"]
        elif outro:
            raise Erro(f"Já existe o casco “{nome}”.")
        elif vsid:
            db.exec("UPDATE vasilhames SET nome = ?, valor = ? WHERE id = ?", nome, valor, vsid)
        else:
            vsid = db.exec("INSERT INTO vasilhames (nome, valor) VALUES (?, ?)", nome, valor).lastrowid
    return db.um("SELECT * FROM vasilhames WHERE id = ?", vsid)


def remover_vasilhame(db, vsid, q=None, d=None, u=None):
    with db.transacao():
        db.exec("UPDATE produtos SET vasilhame_id = NULL WHERE vasilhame_id = ?", vsid)
        db.exec("UPDATE vasilhames SET ativo = 0 WHERE id = ?", vsid)
    return {"ok": True}


def mover_cascos(db, q=None, d=None, u=None):
    """tipo 'emprestar': o cliente levou sem trazer o casco. tipo 'receber': devolveu."""
    d = d or {}
    tipo = d.get("tipo")
    if tipo not in ("emprestar", "receber"):
        raise Erro("Tipo inválido.")
    quantidade = _qtd(d.get("quantidade"))
    with db.transacao():
        cliente = api._cliente(db, d)
        if not cliente:
            raise Erro("Informe o cliente que ficou com os cascos.")
        vs = db.um("SELECT * FROM vasilhames WHERE id = ? AND ativo = 1", int(d.get("vasilhame_id") or 0))
        if not vs:
            raise Erro("Escolha o tipo de casco.")
        if tipo == "receber":
            saldo = db.valor("SELECT COALESCE(SUM(quantidade), 0) FROM vasilhame_movimentos "
                             "WHERE cliente_id = ? AND vasilhame_id = ?", cliente["id"], vs["id"])
            if quantidade > saldo + 0.0005:
                raise Erro(f"{cliente['nome']} está com {saldo:g} de {vs['nome']}. Não dá para receber {quantidade:g}.")
        venda_id = int(d["venda_id"]) if d.get("venda_id") else None
        db.exec("INSERT INTO vasilhame_movimentos (data, cliente_id, vasilhame_id, quantidade, venda_id, usuario_id, observacao) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)", agora(), cliente["id"], vs["id"],
                quantidade if tipo == "emprestar" else -quantidade, venda_id, _uid(u), _texto(d.get("observacao")))
        if venda_id:
            db.exec("UPDATE vendas SET cliente_id = COALESCE(cliente_id, ?) WHERE id = ?", cliente["id"], venda_id)
        registrar(db, u, "cascos emprestados" if tipo == "emprestar" else "cascos devolvidos",
                  f"{cliente['nome']}: {quantidade:g} x {vs['nome']}", venda_id)
    return obter_cliente(db, cliente["id"])


def cascos_na_rua(db, q=None, d=None):
    return db.todos("SELECT m.cliente_id, c.nome AS cliente, c.telefone, vs.nome AS vasilhame, vs.valor, "
                    "SUM(m.quantidade) AS saldo, MIN(m.data) AS desde "
                    "FROM vasilhame_movimentos m JOIN clientes c ON c.id = m.cliente_id "
                    "JOIN vasilhames vs ON vs.id = m.vasilhame_id GROUP BY m.cliente_id, m.vasilhame_id "
                    "HAVING SUM(m.quantidade) > 0.0005 ORDER BY c.nome COLLATE NOCASE")


# ---------------------------------------------------------------- entregas

def listar_entregas(db, q=None, d=None):
    """Entregas em andamento e as concluídas hoje."""
    return db.todos(
        "SELECT v.*, c.nome AS cliente, c.telefone AS cliente_telefone, b.nome AS bairro, cn.nome AS canal "
        "FROM v_vendas v LEFT JOIN clientes c ON c.id = v.cliente_id LEFT JOIN bairros b ON b.id = v.bairro_id "
        "LEFT JOIN canais cn ON cn.id = v.canal_id "
        "WHERE v.tipo = 'entrega' AND v.status != 'cancelada' "
        "AND (v.entrega_status IN ('pendente', 'saiu') OR v.status = 'aberta' OR date(v.aberta_em) = date('now', 'localtime')) "
        "ORDER BY CASE v.entrega_status WHEN 'pendente' THEN 0 WHEN 'saiu' THEN 1 ELSE 2 END, v.aberta_em")


def atualizar_entrega(db, vid, q=None, d=None, u=None):
    d = d or {}
    status = d.get("status")
    if status not in api.STATUS_ENTREGA:
        raise Erro("Situação da entrega inválida.")
    with db.transacao():
        v = api._venda(db, vid)
        if v["tipo"] != "entrega" or v["status"] == "cancelada":
            raise Erro("Esta venda não é uma entrega em andamento.")
        if status != "pendente" and not v["qtd_itens"]:
            raise Erro("A entrega ainda não tem produtos.")
        entregador = _texto(d.get("entregador")) if "entregador" in d else v["entregador"]
        db.exec("UPDATE vendas SET entrega_status = ?, entregador = ? WHERE id = ?", status, entregador, vid)
    return api.obter_venda(db, vid)
