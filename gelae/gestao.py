"""Gestão do dono: formação de preço, canais de aplicativo, contas a pagar, lista de compras e validade."""
import datetime
import math

from . import api
from .acesso import Erro, registrar
from .api import _brl, _centavos, _data, _pct, _texto, _teto, cfg_num
from .banco import agora, hoje


# ---------------------------------------------------------------- formação de preço

def parametros_preco(db):
    """Percentuais que entram no preço: quanto de cada real vendido já tem dono antes do lucro."""
    fixos_mes = api.custos_fixos_no_dia(db.todos("SELECT * FROM custos_fixos WHERE ativo = 1"), hoje())
    esperado = int(cfg_num(db, "venda_mensal_esperada"))
    origem = "informada"
    if not esperado:
        esperado = db.valor("SELECT COALESCE(SUM(total), 0) FROM v_vendas WHERE status = 'fechada' "
                            "AND date(fechada_em) >= date('now', 'localtime', '-30 days')")
        origem = "últimos 30 dias"
    return {
        "fixos_mes": fixos_mes,
        "venda_mensal": esperado,
        "venda_mensal_origem": origem,
        "fixos_pct": round(fixos_mes / esperado * 100, 2) if esperado else 0.0,
        "variaveis_pct": cfg_num(db, "variaveis_pct"),
        "taxa_pct": cfg_num(db, "taxa_media_pct"),
        "margem_varejo": cfg_num(db, "margem_varejo", 20),
        "margem_atacado": cfg_num(db, "margem_atacado", 10),
        "arredondar": int(cfg_num(db, "arredondar", 10)) or 1,
    }


def _sugerir(custo, encargos_pct, margem_pct, arredondar):
    """Preço em que, tirados os encargos (% da venda), sobra a margem pedida. None se a conta não fecha."""
    soma = encargos_pct + margem_pct
    if custo <= 0 or soma >= 95:
        return None
    return _teto(custo / (1 - soma / 100), arredondar)


def tabela_precos(db, q=None, d=None):
    par = parametros_preco(db)
    encargos = par["fixos_pct"] + par["variaveis_pct"] + par["taxa_pct"]
    canais = db.todos("SELECT * FROM canais WHERE ativo = 1 ORDER BY nome")
    for c in canais:
        # Acréscimo que mantém no aplicativo o mesmo lucro em reais do balcão.
        sobra_balcao = 1 - (par["variaveis_pct"] + par["taxa_pct"]) / 100
        sobra_canal = 1 - (par["variaveis_pct"] + c["comissao"]) / 100
        c["ajuste_sugerido"] = round((sobra_balcao / sobra_canal - 1) * 100, 1) if sobra_canal > 0.05 else None
    produtos = []
    for p in api.listar_produtos(db):
        margem = p["margem"]
        origem = "do produto"
        if margem is None:
            margem = db.valor("SELECT margem FROM categorias WHERE id = ?", p["categoria_id"])
            origem = "da categoria"
        if margem is None:
            margem, origem = par["margem_varejo"], "padrão"
        sugerido = _sugerir(p["custo"], encargos, margem, par["arredondar"])
        sugerido_cx = None
        if p["unidades_caixa"] > 1:
            sugerido_cx = _sugerir(p["custo"] * p["unidades_caixa"], encargos, par["margem_atacado"], par["arredondar"])
        sobra = int(round(p["preco"] - p["custo"] - p["preco"] * encargos / 100))
        produtos.append({
            "id": p["id"], "nome": p["nome"], "categoria": p["categoria"], "custo": p["custo"],
            "preco": p["preco"], "preco_caixa": p["preco_caixa"], "unidades_caixa": p["unidades_caixa"],
            "margem": margem, "margem_origem": origem, "margem_propria": p["margem"],
            "sugerido": sugerido, "sugerido_caixa": sugerido_cx,
            "lucro_real": sobra,
            "margem_real": round(sobra / p["preco"] * 100, 1) if p["preco"] else None,
            "situacao": ("sem custo" if p["custo"] <= 0 else "prejuízo" if sobra < 0
                         else "abaixo" if sugerido and p["preco"] < sugerido else "ok"),
            "canais": {c["id"]: api.preco_no_canal(db, p["preco"], c) for c in canais},
        })
    return {"parametros": par, "encargos_pct": round(encargos, 2), "canais": canais, "produtos": produtos,
            "categorias": db.todos("SELECT * FROM categorias ORDER BY nome")}


def aplicar_precos(db, q=None, d=None, u=None):
    """Passa o preço sugerido para os produtos escolhidos."""
    ids = [int(x) for x in (d or {}).get("ids") or []]
    if not ids:
        raise Erro("Marque os produtos que vão receber o preço sugerido.")
    tabela = {p["id"]: p for p in tabela_precos(db)["produtos"]}
    mudou = 0
    with db.transacao():
        for pid in ids:
            p = tabela.get(pid)
            if not p or not p["sugerido"]:
                continue
            caixa = p["sugerido_caixa"] if (p["unidades_caixa"] > 1 and p["sugerido_caixa"]) else p["preco_caixa"]
            if p["sugerido"] == p["preco"] and caixa == p["preco_caixa"]:
                continue
            db.exec("UPDATE produtos SET preco = ?, preco_caixa = ? WHERE id = ?", p["sugerido"], caixa, pid)
            registrar(db, u, "preço alterado", f"{p['nome']}: {_brl(p['preco'])} → {_brl(p['sugerido'])} (sugerido)")
            mudou += 1
    return {"alterados": mudou}


def salvar_margem_categoria(db, cid, q=None, d=None, u=None):
    margem = (d or {}).get("margem")
    db.exec("UPDATE categorias SET margem = ? WHERE id = ?",
            None if margem in (None, "") else _pct(margem, "Margem", 95), cid)
    return {"ok": True}


# ---------------------------------------------------------------- canais (iFood, Zé Delivery)

def listar_canais(db, q=None, d=None):
    return db.todos("SELECT * FROM canais WHERE ativo = 1 ORDER BY nome")


def salvar_canal(db, cid=None, q=None, d=None, u=None):
    d = d or {}
    nome = _texto(d.get("nome"))
    if not nome:
        raise Erro("Informe o nome do aplicativo (ex.: iFood).")
    comissao = _pct(d.get("comissao"), "Comissão", 60)
    ajuste = _pct(d.get("ajuste"), "Acréscimo no preço", 200)
    with db.transacao():
        outro = db.um("SELECT id FROM canais WHERE nome = ? AND id != ?", nome, cid or 0)
        if outro and cid:
            raise Erro(f"Já existe o canal “{nome}”.")
        if outro:
            cid = outro["id"]
        if cid:
            db.exec("UPDATE canais SET nome = ?, comissao = ?, ajuste = ?, ativo = 1 WHERE id = ?",
                    nome, comissao, ajuste, cid)
        else:
            cid = db.exec("INSERT INTO canais (nome, comissao, ajuste) VALUES (?, ?, ?)", nome, comissao, ajuste).lastrowid
        registrar(db, u, "canal salvo", f"{nome}: comissão {comissao:g}%, acréscimo no preço {ajuste:g}%")
    return db.um("SELECT * FROM canais WHERE id = ?", cid)


def remover_canal(db, cid, q=None, d=None, u=None):
    db.exec("UPDATE canais SET ativo = 0 WHERE id = ?", cid)
    return {"ok": True}


# ---------------------------------------------------------------- contas a pagar

def listar_contas(db, q=None, d=None):
    q = q or {}
    if q.get("pagas"):
        return db.todos("SELECT * FROM contas_pagar WHERE paga_em IS NOT NULL ORDER BY paga_em DESC LIMIT 200")
    return db.todos("SELECT * FROM contas_pagar WHERE paga_em IS NULL ORDER BY vencimento, id")


def salvar_conta(db, cid=None, q=None, d=None, u=None):
    d = d or {}
    descricao = _texto(d.get("descricao"))
    if not descricao:
        raise Erro("Informe o que é a conta (ex.: Boleto Ambev, Luz de dezembro).")
    valor = _centavos(d.get("valor"), "o valor")
    if not valor:
        raise Erro("O valor precisa ser maior que zero.")
    if not d.get("vencimento"):
        raise Erro("Informe o vencimento.")
    campos = [descricao, _texto(d.get("fornecedor")), _texto(d.get("categoria")), _data(d["vencimento"], "vencimento"), valor]
    with db.transacao():
        if cid:
            atual = db.um("SELECT * FROM contas_pagar WHERE id = ?", cid)
            if not atual:
                raise Erro("Conta não encontrada.", 404)
            if atual["paga_em"]:
                raise Erro("Esta conta já foi paga.")
            db.exec("UPDATE contas_pagar SET descricao = ?, fornecedor = ?, categoria = ?, vencimento = ?, valor = ? "
                    "WHERE id = ?", *campos, cid)
        else:
            cid = db.exec("INSERT INTO contas_pagar (descricao, fornecedor, categoria, vencimento, valor, criado_em) "
                          "VALUES (?, ?, ?, ?, ?, ?)", *campos, agora()).lastrowid
    return db.um("SELECT * FROM contas_pagar WHERE id = ?", cid)


def pagar_conta(db, cid, q=None, d=None, u=None):
    """Conta com categoria vira despesa no dia do pagamento. Compra de mercadoria não: o custo já entra na venda."""
    d = d or {}
    with db.transacao():
        c = db.um("SELECT * FROM contas_pagar WHERE id = ?", cid)
        if not c:
            raise Erro("Conta não encontrada.", 404)
        if c["paga_em"]:
            raise Erro("Esta conta já foi paga.")
        data = _data(d.get("data"))
        despesa_id = None
        if c["categoria"]:
            despesa_id = api.criar_despesa(db, d={"data": data, "categoria": c["categoria"], "descricao": c["descricao"],
                                                  "valor": c["valor"], "saiu_do_caixa": d.get("saiu_do_caixa")}, u=u)["id"]
        elif d.get("saiu_do_caixa"):
            api.movimento_caixa(db, d={"tipo": "sangria", "valor": c["valor"],
                                       "motivo": "Pagamento: " + c["descricao"]}, u=u)
        db.exec("UPDATE contas_pagar SET paga_em = ?, despesa_id = ? WHERE id = ?", data, despesa_id, cid)
        registrar(db, u, "conta paga", f"{c['descricao']}: {_brl(c['valor'])}")
    return db.um("SELECT * FROM contas_pagar WHERE id = ?", cid)


def remover_conta(db, cid, q=None, d=None, u=None):
    c = db.um("SELECT * FROM contas_pagar WHERE id = ?", cid)
    if not c:
        raise Erro("Conta não encontrada.", 404)
    if c["paga_em"]:
        raise Erro("Conta já paga não pode ser apagada.")
    db.exec("DELETE FROM contas_pagar WHERE id = ?", cid)
    return {"ok": True}


# ---------------------------------------------------------------- lista de compras e validade

def sugestao_compras(db, q=None, d=None):
    """O que comprar para o estoque durar N dias, pelo que vendeu nos últimos 30."""
    try:
        dias = max(1, min(int((q or {}).get("dias") or 7), 60))
    except ValueError:
        dias = 7
    lista = []
    for p in api.listar_produtos(db):
        if not p["controla_estoque"]:
            continue
        por_dia = p["vendidos_30d"] / 30
        alvo = max(p["estoque_minimo"], por_dia * dias)
        falta = alvo - p["estoque"]
        if falta <= 0:
            continue
        cx = p["unidades_caixa"]
        comprar = math.ceil(falta / cx) * cx if cx > 1 else math.ceil(falta)
        lista.append({
            "id": p["id"], "nome": p["nome"], "categoria": p["categoria"], "estoque": p["estoque"],
            "estoque_minimo": p["estoque_minimo"], "vende_por_dia": round(por_dia, 2),
            "dura_dias": round(p["estoque"] / por_dia, 1) if por_dia > 0 and p["estoque"] > 0 else 0,
            "comprar": comprar, "caixas": comprar // cx if cx > 1 else None, "unidades_caixa": cx,
            "custo": p["custo"], "valor": int(round(comprar * p["custo"])),
        })
    lista.sort(key=lambda x: (x["dura_dias"], x["nome"]))
    return {"dias": dias, "itens": lista, "total": sum(x["valor"] for x in lista)}


def vencendo(db, q=None, d=None):
    """Entradas com validade próxima que, pela ordem de chegada, ainda devem estar na prateleira."""
    limite = (datetime.date.today() + datetime.timedelta(days=int(cfg_num(db, "validade_alerta_dias", 30)))).isoformat()
    saida = []
    for ci in db.todos("SELECT ci.*, p.nome, p.estoque, c.data AS comprado_em FROM compra_itens ci "
                       "JOIN produtos p ON p.id = ci.produto_id JOIN compras c ON c.id = ci.compra_id "
                       "WHERE ci.validade IS NOT NULL AND ci.validade <= ? AND p.ativo = 1 AND p.estoque > 0 "
                       "ORDER BY ci.validade", limite):
        # O que entrou depois sai por último: se o estoque é maior que as entradas posteriores, sobra deste lote.
        depois = db.valor("SELECT COALESCE(SUM(quantidade), 0) FROM compra_itens WHERE produto_id = ? AND id > ?",
                          ci["produto_id"], ci["id"])
        resta = min(ci["quantidade"], ci["estoque"] - depois)
        if resta > 0:
            saida.append({"produto_id": ci["produto_id"], "nome": ci["nome"], "validade": ci["validade"],
                          "quantidade": round(resta, 3), "comprado_em": ci["comprado_em"],
                          "vencido": ci["validade"] < hoje()})
    return saida
