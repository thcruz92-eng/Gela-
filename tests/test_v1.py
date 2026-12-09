"""Testes das regras que entraram na versão 1.0: acesso, trilha do dinheiro, fiado, entregas, preços."""
import datetime
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from gelae import acesso, api, clientes, gestao  # noqa: E402
from gelae.banco import Banco, hoje  # noqa: E402
from gelae.servidor import criar_servidor  # noqa: E402

DONO = {"id": 1, "nome": "Dono", "perfil": "dono"}
FUNC = {"id": 2, "nome": "Zé", "perfil": "funcionario"}


class Base(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.mkdtemp()
        self.db = Banco(os.path.join(self.pasta, "t.db"))
        self.skol = api.salvar_produto(self.db, d={
            "nome": "Skol Lata 350ml", "categoria": "Cervejas", "preco": 500, "custo": 300,
            "unidades_caixa": 12, "preco_caixa": 5000, "estoque_inicial": 48})
        self.agua = api.salvar_produto(self.db, d={"nome": "Água Mineral", "preco": 300, "custo": 100,
                                                   "estoque_inicial": 10})

    def tearDown(self):
        self.db.fechar()

    def venda(self, qtd=2, **extra):
        v = api.criar_venda(self.db, d={"tipo": "balcao", **extra})
        return api.adicionar_item(self.db, v["id"], d={"produto_id": self.skol["id"], "quantidade": qtd})


class TestDinheiro(Base):
    def test_desfazer_pagamento_deixa_rastro(self):
        api.abrir_caixa(self.db, d={})
        v = self.venda()
        v = api.pagar(self.db, v["id"], d={"forma": "pix", "valor": 400})
        v = api.desfazer_pagamento(self.db, v["id"], v["pagamentos"][0]["id"], u=FUNC)
        self.assertEqual(v["pago"], 0)
        self.assertEqual(len(v["pagamentos"]), 1)          # continua lá, riscado
        self.assertEqual(v["pagamentos"][0]["estornado"], 1)
        self.assertEqual(v["pagamentos"][0]["estornado_por"], 2)
        self.assertEqual(api.obter_caixa(self.db)["caixa"]["desfeitos"], 1)
        acoes = [r["acao"] for r in acesso.listar_registro(self.db)]
        self.assertIn("pagamento desfeito", acoes)

    def test_cancelar_venda_de_caixa_fechado_nao_mexe_no_fechamento(self):
        api.abrir_caixa(self.db, d={"valor_abertura": 1000})
        v = self.venda()
        v = api.pagar(self.db, v["id"], d={"forma": "dinheiro", "valor": 1000})
        antigo = api.fechar_caixa(self.db, d={"valor_contado": 2000})
        self.assertEqual(antigo["diferenca"], 0)
        with self.assertRaises(api.Erro) as e:             # sem caixa aberto não tem de onde devolver
            api.cancelar_venda(self.db, v["id"], d={"motivo": "cliente devolveu"})
        self.assertEqual(e.exception.status, 409)
        api.abrir_caixa(self.db, d={"valor_abertura": 5000})
        api.cancelar_venda(self.db, v["id"], d={"motivo": "cliente devolveu"})
        depois = api.resumo_caixa(self.db, antigo["id"])
        self.assertEqual(depois["esperado_dinheiro"], 2000)  # o caixa conferido continua igual
        self.assertEqual(depois["diferenca"], 0)
        hoje_cx = api.obter_caixa(self.db)["caixa"]
        self.assertEqual(hoje_cx["esperado_dinheiro"], 4000)  # a devolução saiu do caixa de hoje
        self.assertEqual(api.obter_produto(self.db, self.skol["id"])["estoque"], 48)

    def test_funcionario_nao_cancela_venda_paga_nem_passa_do_desconto(self):
        api.abrir_caixa(self.db, d={})
        v = self.venda(10)                                  # 50,00
        with self.assertRaises(api.Erro) as e:
            api.atualizar_venda(self.db, v["id"], d={"desconto": 1000}, u=FUNC)   # 20% > 5%
        self.assertEqual(e.exception.status, 403)
        api.atualizar_venda(self.db, v["id"], d={"desconto": 250}, u=FUNC)        # 5% pode
        api.atualizar_venda(self.db, v["id"], d={"desconto": 1000}, u=DONO)
        api.pagar(self.db, v["id"], d={"forma": "pix", "valor": 1000})
        with self.assertRaises(api.Erro) as e:
            api.cancelar_venda(self.db, v["id"], d={"motivo": "x"}, u=FUNC)
        self.assertEqual(e.exception.status, 403)
        vazia = api.criar_venda(self.db, d={"nome": "Mesa 9"}, u=FUNC)
        api.cancelar_venda(self.db, vazia["id"], u=FUNC)    # comanda sem pagamento o funcionário cancela

    def test_estoque_zerado_avisa_ou_bloqueia(self):
        v = api.criar_venda(self.db, d={"tipo": "balcao"})
        v = api.adicionar_item(self.db, v["id"], d={"produto_id": self.agua["id"], "quantidade": 11})
        self.assertIn("contagem", v["aviso"])
        api.salvar_config(self.db, d={"bloquear_sem_estoque": "1"})
        with self.assertRaises(api.Erro):
            api.adicionar_item(self.db, v["id"], d={"produto_id": self.agua["id"]})

    def test_custo_fixo_com_vigencia_nao_reescreve_o_passado(self):
        cf = api.salvar_custo_fixo(self.db, d={"descricao": "Aluguel", "valor": 300000, "desde": "2020-01-01"})
        api.salvar_custo_fixo(self.db, cf["id"], d={"descricao": "Aluguel", "valor": 600000})
        antigo = api.relatorio(self.db, q={"de": "2020-03-01", "ate": "2020-03-31"})
        self.assertEqual(antigo["custos_fixos"], 300000)
        vigentes = api.listar_custos_fixos(self.db)
        self.assertEqual([f["valor"] for f in vigentes], [600000])

    def test_sobra_de_contagem_aparece_separada_da_perda(self):
        api.ajuste_estoque(self.db, d={"produto_id": self.agua["id"], "tipo": "perda", "quantidade": 2})
        api.ajuste_estoque(self.db, d={"produto_id": self.skol["id"], "tipo": "contagem", "quantidade": 49})
        r = api.relatorio(self.db, q={"de": hoje(), "ate": hoje()})
        self.assertEqual(r["perdas_brutas"], 200)
        self.assertEqual(r["sobras"], 300)

    def test_transferir_itens_entre_comandas(self):
        a = api.criar_venda(self.db, d={"nome": "Mesa 1"})
        api.adicionar_item(self.db, a["id"], d={"produto_id": self.skol["id"], "quantidade": 4})
        a = api.adicionar_item(self.db, a["id"], d={"produto_id": self.agua["id"]})
        item = [i for i in a["itens"] if i["produto_id"] == self.skol["id"]][0]
        r = api.transferir_itens(self.db, a["id"], d={"novo_nome": "João", "itens": [{"id": item["id"], "quantidade": 3}]})
        self.assertEqual(r["origem"]["total"], 500 + 300)
        self.assertEqual(r["destino"]["total"], 1500)
        self.assertEqual(api.obter_produto(self.db, self.skol["id"])["estoque"], 44)  # estoque não mexe


class TestFiadoECascos(Base):
    def test_fiado_vira_conta_a_receber_e_entra_no_caixa_quando_paga(self):
        api.abrir_caixa(self.db, d={})
        v = self.venda(4)                                   # 20,00
        v = api.pagar(self.db, v["id"], d={"forma": "fiado", "valor": 2000, "cliente": "Seu Jorge"})
        self.assertEqual(v["status"], "fechada")
        cx = api.obter_caixa(self.db)["caixa"]
        self.assertEqual(cx["total_recebido"], 0)           # fiado ainda não é dinheiro
        cli = clientes.listar_clientes(self.db, q={"devendo": "1"})
        self.assertEqual((cli[0]["nome"], cli[0]["devendo"]), ("Seu Jorge", 2000))
        with self.assertRaises(api.Erro):
            clientes.receber_fiado(self.db, cli[0]["id"], d={"forma": "dinheiro", "valor": 2500})
        c = clientes.receber_fiado(self.db, cli[0]["id"], d={"forma": "dinheiro", "valor": 1500})
        self.assertEqual(c["devendo"], 500)
        cx = api.obter_caixa(self.db)["caixa"]
        self.assertEqual(cx["esperado_dinheiro"], 1500)
        self.assertEqual(api.relatorio(self.db, q={})["fiado_a_receber"], 500)

    def test_limite_de_fiado_barra_o_funcionario(self):
        api.abrir_caixa(self.db, d={})
        c = clientes.salvar_cliente(self.db, d={"nome": "Maria", "limite_fiado": 1000})
        v = self.venda(4)
        with self.assertRaises(api.Erro) as e:
            api.pagar(self.db, v["id"], d={"forma": "fiado", "valor": 2000, "cliente_id": c["id"]}, u=FUNC)
        self.assertEqual(e.exception.status, 403)
        api.pagar(self.db, v["id"], d={"forma": "fiado", "valor": 2000, "cliente_id": c["id"]}, u=DONO)

    def test_cascos_emprestados_e_devolvidos(self):
        vs = clientes.salvar_vasilhame(self.db, d={"nome": "Garrafa 600 ml", "valor": 150})
        c = clientes.mover_cascos(self.db, d={"tipo": "emprestar", "cliente": "Bar do Tião",
                                              "vasilhame_id": vs["id"], "quantidade": 24})
        self.assertEqual(c["cascos"][0]["saldo"], 24)
        with self.assertRaises(api.Erro):
            clientes.mover_cascos(self.db, d={"tipo": "receber", "cliente_id": c["id"], "vasilhame_id": vs["id"],
                                              "quantidade": 30})
        clientes.mover_cascos(self.db, d={"tipo": "receber", "cliente_id": c["id"], "vasilhame_id": vs["id"],
                                          "quantidade": 20})
        self.assertEqual(clientes.cascos_na_rua(self.db)[0]["saldo"], 4)


class TestEntregasECanais(Base):
    def test_entrega_com_taxa_do_bairro(self):
        api.abrir_caixa(self.db, d={})
        b = clientes.salvar_bairro(self.db, d={"nome": "Centro", "taxa": 700})
        v = api.criar_venda(self.db, d={"tipo": "entrega", "cliente": "Ana", "endereco": "Rua A, 10",
                                        "bairro_id": b["id"]})
        v = api.adicionar_item(self.db, v["id"], d={"produto_id": self.skol["id"], "embalagem": "cx"})
        self.assertEqual(v["total"], 5700)
        self.assertEqual(len(clientes.listar_entregas(self.db)), 1)
        v = clientes.atualizar_entrega(self.db, v["id"], d={"status": "saiu", "entregador": "Beto"})
        v = api.pagar(self.db, v["id"], d={"forma": "dinheiro", "valor": 5700})
        v = clientes.atualizar_entrega(self.db, v["id"], d={"status": "entregue"})
        self.assertEqual((v["status"], v["entrega_status"], v["entregador"]), ("fechada", "entregue", "Beto"))

    def test_pedido_de_aplicativo_usa_preco_do_canal_e_desconta_comissao(self):
        api.abrir_caixa(self.db, d={})
        canal = gestao.salvar_canal(self.db, d={"nome": "iFood", "comissao": 20, "ajuste": 25})
        v = api.criar_venda(self.db, d={"tipo": "entrega", "canal_id": canal["id"], "nome": "iFood 1234"})
        v = api.adicionar_item(self.db, v["id"], d={"produto_id": self.skol["id"], "quantidade": 2})
        self.assertEqual(v["itens"][0]["preco_unit"], 630)   # 5,00 + 25% = 6,25, sobe para 6,30
        v = api.pagar(self.db, v["id"], d={"forma": "canal", "valor": v["total"]})
        self.assertEqual(v["pagamentos"][0]["taxa"], 252)    # 20% de 12,60
        r = api.relatorio(self.db, q={})
        self.assertEqual(r["por_canal"][0]["nome"], "iFood")
        self.assertEqual(api.obter_caixa(self.db)["caixa"]["total_recebido"], 0)


class TestGestao(Base):
    def test_preco_sugerido_bate_com_o_exemplo_do_manual(self):
        # Whisky custo 78,90; custos fixos 13,1%; imposto 4%; margem 20% -> 125,50.
        w = api.salvar_produto(self.db, d={"nome": "Whisky", "preco": 10000, "custo": 7890})
        api.salvar_custo_fixo(self.db, d={"descricao": "Aluguel", "valor": 131000})
        api.salvar_config(self.db, d={"venda_mensal_esperada": 1000000, "variaveis_pct": "4", "taxa_media_pct": "0",
                                      "margem_varejo": "20", "arredondar": 50})
        t = gestao.tabela_precos(self.db)
        linha = [p for p in t["produtos"] if p["id"] == w["id"]][0]
        self.assertEqual(t["parametros"]["fixos_pct"], 13.1)
        self.assertEqual(linha["sugerido"], 12550)
        self.assertEqual(linha["situacao"], "abaixo")
        gestao.aplicar_precos(self.db, d={"ids": [w["id"]]})
        self.assertEqual(api.obter_produto(self.db, w["id"])["preco"], 12550)

    def test_acrescimo_do_canal_que_mantem_o_resultado(self):
        api.salvar_config(self.db, d={"variaveis_pct": "4", "taxa_media_pct": "2"})
        gestao.salvar_canal(self.db, d={"nome": "iFood", "comissao": 23, "ajuste": 0})
        c = gestao.tabela_precos(self.db)["canais"][0]
        # balcão sobra 94% do preço; no canal sobra 73%: 0,94 / 0,73 = +28,8%
        self.assertEqual(c["ajuste_sugerido"], 28.8)

    def test_conta_a_pagar_vira_despesa_so_quando_tem_categoria(self):
        api.abrir_caixa(self.db, d={})
        api.entrada_estoque(self.db, d={"fornecedor": "Ambev", "vencimento": "2030-01-10",
                                        "itens": [{"produto_id": self.skol["id"], "quantidade": 12, "custo_unit": 300}]})
        luz = gestao.salvar_conta(self.db, d={"descricao": "Luz", "categoria": "Energia", "vencimento": hoje(),
                                              "valor": 25000})
        contas = gestao.listar_contas(self.db)
        self.assertEqual(len(contas), 2)
        gestao.pagar_conta(self.db, luz["id"], d={})
        boleto = [c for c in contas if c["compra_id"]][0]
        gestao.pagar_conta(self.db, boleto["id"], d={})
        r = api.relatorio(self.db, q={})
        self.assertEqual(r["despesas"], 25000)               # a mercadoria não vira despesa
        self.assertEqual(gestao.listar_contas(self.db), [])

    def test_lista_de_compras_e_validade(self):
        api.abrir_caixa(self.db, d={})
        v = self.venda(45)                                   # sobram 3 latas
        api.pagar(self.db, v["id"], d={"forma": "pix", "valor": v["total"]})
        s = gestao.sugestao_compras(self.db, q={"dias": "10"})
        item = [i for i in s["itens"] if i["id"] == self.skol["id"]][0]
        self.assertEqual(item["comprar"], 12)                # 1,5/dia x 10 = 15; falta 12 = 1 caixa
        self.assertEqual(item["caixas"], 1)
        perto = (datetime.date.today() + datetime.timedelta(days=5)).isoformat()
        api.entrada_estoque(self.db, d={"itens": [{"produto_id": self.agua["id"], "quantidade": 6, "custo_unit": 100,
                                                   "validade": perto}]})
        api.entrada_estoque(self.db, d={"itens": [{"produto_id": self.agua["id"], "quantidade": 12, "custo_unit": 100}]})
        ven = gestao.vencendo(self.db)
        self.assertEqual((ven[0]["nome"], ven[0]["quantidade"]), ("Água Mineral", 6))


class TestAcessoHttp(Base):
    def setUp(self):
        super().setUp()
        self.srv = criar_servidor(self.db, 0)
        self.url = f"http://127.0.0.1:{self.srv.server_address[1]}"
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        super().tearDown()

    def chamar(self, metodo, caminho, corpo=None, cookie=None, bruto=None):
        dados = bruto if bruto is not None else (json.dumps(corpo).encode() if corpo is not None else None)
        req = urllib.request.Request(self.url + caminho, data=dados, method=metodo)
        req.add_header("Content-Type", "application/octet-stream" if bruto is not None else "application/json")
        req.add_header("X-Gelae", "1")
        if cookie:
            req.add_header("Cookie", cookie)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read(), (r.headers.get("Set-Cookie") or "").split(";")[0]
        except urllib.error.HTTPError as e:
            return e.code, e.read(), ""

    def test_login_perfis_e_custo_escondido(self):
        status, corpo, _ = self.chamar("GET", "/api/sessao")
        self.assertTrue(json.loads(corpo)["primeiro_acesso"])
        self.assertEqual(self.chamar("GET", "/api/produtos")[0], 401)
        status, _, dono = self.chamar("POST", "/api/primeiro-acesso",
                                      {"nome": "Carlos", "usuario": "carlos", "senha": "segredo1"})
        self.assertEqual(status, 200)
        self.assertEqual(self.chamar("POST", "/api/primeiro-acesso",
                                     {"nome": "X", "usuario": "x", "senha": "segredo1"})[0], 409)
        status, _, _ = self.chamar("POST", "/api/usuarios", {"nome": "Zé", "usuario": "ze", "senha": "1234"}, dono)
        self.assertEqual(status, 200)
        self.assertEqual(self.chamar("POST", "/api/entrar", {"usuario": "ze", "senha": "errada"})[0], 401)
        status, _, func = self.chamar("POST", "/api/entrar", {"usuario": "ze", "senha": "1234"})
        self.assertEqual(status, 200)

        _, corpo, _ = self.chamar("GET", "/api/produtos", cookie=dono)
        self.assertIn("custo", json.loads(corpo)[0])
        _, corpo, _ = self.chamar("GET", "/api/produtos", cookie=func)
        self.assertNotIn("custo", json.loads(corpo)[0])
        self.assertEqual(self.chamar("GET", "/api/relatorio", cookie=func)[0], 403)
        self.assertEqual(self.chamar("GET", "/backup", cookie=func)[0], 403)
        self.assertEqual(self.chamar("GET", "/backup", cookie=dono)[0], 200)
        self.assertEqual(self.chamar("PUT", f"/api/produtos/{self.skol['id']}", {"nome": "Skol", "preco": 1}, func)[0], 403)

        # Fechamento cego: o funcionário não vê quanto o sistema espera na gaveta.
        self.chamar("POST", "/api/caixa/abrir", {"valor_abertura": 1000}, func)
        _, corpo, _ = self.chamar("GET", "/api/caixa", cookie=func)
        self.assertNotIn("esperado_dinheiro", json.loads(corpo)["caixa"])
        _, corpo, _ = self.chamar("GET", "/api/caixa", cookie=dono)
        self.assertEqual(json.loads(corpo)["caixa"]["esperado_dinheiro"], 1000)

        # A venda fica no nome de quem abriu.
        _, corpo, _ = self.chamar("POST", "/api/vendas", {"tipo": "balcao"}, func)
        self.assertEqual(json.loads(corpo)["atendente"], "Zé")

        # Desligar o acesso derruba a sessão do funcionário.
        self.chamar("PUT", "/api/usuarios/2", {"nome": "Zé", "usuario": "ze", "ativo": False}, dono)
        self.assertEqual(self.chamar("GET", "/api/produtos", cookie=func)[0], 401)

    def test_senha_errada_bloqueia_depois_de_cinco(self):
        self.chamar("POST", "/api/primeiro-acesso", {"nome": "Carlos", "usuario": "carlos", "senha": "segredo1"})
        for _ in range(5):
            self.assertEqual(self.chamar("POST", "/api/entrar", {"usuario": "carlos", "senha": "x"})[0], 401)
        self.assertEqual(self.chamar("POST", "/api/entrar", {"usuario": "carlos", "senha": "segredo1"})[0], 429)

    def test_restaurar_recusa_arquivo_que_nao_e_copia(self):
        _, _, dono = self.chamar("POST", "/api/primeiro-acesso", {"nome": "C", "usuario": "c", "senha": "segredo1"})
        status, corpo, _ = self.chamar("POST", "/api/restaurar", cookie=dono, bruto=b"isto nao e um banco" * 50)
        self.assertEqual(status, 400)
        _, copia, _ = self.chamar("GET", "/backup", cookie=dono)
        status, corpo, _ = self.chamar("POST", "/api/restaurar", cookie=dono, bruto=copia)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(corpo)["produtos"], 2)
        self.assertTrue(os.path.isfile(os.path.join(self.pasta, "restaurar.db")))


if __name__ == "__main__":
    unittest.main()
