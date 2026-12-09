"""Banco de dados local (SQLite) do sistema Gelaê.

Dinheiro sempre em centavos (inteiro). Quantidade em REAL (permite kg de gelo, por exemplo).
Datas em texto 'AAAA-MM-DD HH:MM:SS', hora local.
"""
import contextlib
import datetime
import os
import shutil
import sqlite3
import threading
import unicodedata


def agora():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def hoje():
    return datetime.date.today().isoformat()


def normalizar(txt):
    """Minúsculas e sem acento, para busca ('Água' acha 'agua')."""
    txt = unicodedata.normalize("NFD", str(txt or ""))
    return "".join(c for c in txt if unicodedata.category(c) != "Mn").lower()


def pasta_dados():
    base = os.environ.get("GELAE_DADOS") or os.path.join(
        os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "Gelae")
    os.makedirs(base, exist_ok=True)
    return base


CONFIG_PADRAO = {
    "nome_loja": "Gelaê - Cidade Alta",
    "endereco": "",
    "telefone": "",
    "documento": "",
    "mensagem_cupom": "Obrigado pela preferência! Se beber, não dirija.",
    "largura_cupom": "80",
    "imprimir_ao_fechar": "0",
    # Taxa da maquininha por forma de pagamento, em % (texto com ponto decimal).
    "taxa_dinheiro": "0",
    "taxa_pix": "0",
    "taxa_debito": "1.5",
    "taxa_credito": "3.5",
    "taxa_fiado": "0",
    "taxa_canal": "0",
    # Regras da venda.
    "desconto_max_funcionario": "5",      # % máximo de desconto que o funcionário pode dar
    "fechamento_cego": "1",               # funcionário conta a gaveta sem ver o valor esperado
    "bloquear_sem_estoque": "0",          # 1 = não deixa vender produto com estoque zerado
    "mesas": "10",                        # atalhos "Mesa 1..N" na nova comanda
    # Formação de preço (tela Preços).
    "venda_mensal_esperada": "0",         # em centavos; 0 = usa o vendido nos últimos 30 dias
    "variaveis_pct": "0",                 # imposto, comissão, sacola (% da venda)
    "taxa_media_pct": "1.5",              # média das taxas de pagamento (% da venda)
    "margem_varejo": "20",
    "margem_atacado": "10",
    "arredondar": "10",                   # centavos: o preço sugerido sobe até o múltiplo
    # Outros.
    "chave_pix": "",
    "pasta_copia": "",                    # segunda cópia de segurança (pen drive, outra unidade)
    "validade_alerta_dias": "30",
}

# Cada item é uma versão do banco. Nunca alterar um item já publicado: acrescentar outro no fim.
MIGRACOES = [
    """
    CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT);

    CREATE TABLE categorias (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL UNIQUE COLLATE NOCASE
    );

    CREATE TABLE produtos (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL,
        categoria_id INTEGER REFERENCES categorias(id),
        codigo_barras TEXT,
        unidade TEXT NOT NULL DEFAULT 'un',
        preco INTEGER NOT NULL DEFAULT 0,
        unidades_caixa INTEGER NOT NULL DEFAULT 1,
        preco_caixa INTEGER NOT NULL DEFAULT 0,
        custo INTEGER NOT NULL DEFAULT 0,
        estoque REAL NOT NULL DEFAULT 0,
        estoque_minimo REAL NOT NULL DEFAULT 0,
        controla_estoque INTEGER NOT NULL DEFAULT 1,
        ativo INTEGER NOT NULL DEFAULT 1,
        criado_em TEXT NOT NULL
    );
    CREATE INDEX ix_produtos_codigo ON produtos(codigo_barras);

    CREATE TABLE compras (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        fornecedor TEXT,
        observacao TEXT,
        total INTEGER NOT NULL DEFAULT 0,
        criado_em TEXT NOT NULL
    );

    CREATE TABLE compra_itens (
        id INTEGER PRIMARY KEY,
        compra_id INTEGER NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
        produto_id INTEGER NOT NULL REFERENCES produtos(id),
        quantidade REAL NOT NULL,
        custo_unit INTEGER NOT NULL
    );

    -- Todo movimento de estoque: inicial, entrada, venda, estorno, ajuste, perda.
    CREATE TABLE movimentos (
        id INTEGER PRIMARY KEY,
        produto_id INTEGER NOT NULL REFERENCES produtos(id),
        data TEXT NOT NULL,
        tipo TEXT NOT NULL,
        quantidade REAL NOT NULL,
        custo_unit INTEGER NOT NULL DEFAULT 0,
        referencia TEXT,
        observacao TEXT
    );
    CREATE INDEX ix_movimentos_produto ON movimentos(produto_id, data);
    CREATE INDEX ix_movimentos_data ON movimentos(data);

    CREATE TABLE caixas (
        id INTEGER PRIMARY KEY,
        aberto_em TEXT NOT NULL,
        fechado_em TEXT,
        valor_abertura INTEGER NOT NULL DEFAULT 0,
        valor_contado INTEGER,
        observacao TEXT
    );

    CREATE TABLE caixa_movimentos (
        id INTEGER PRIMARY KEY,
        caixa_id INTEGER NOT NULL REFERENCES caixas(id),
        data TEXT NOT NULL,
        tipo TEXT NOT NULL,
        valor INTEGER NOT NULL,
        motivo TEXT
    );

    -- Venda de balcão e comanda são a mesma coisa: uma venda que fica aberta até ser paga.
    CREATE TABLE vendas (
        id INTEGER PRIMARY KEY,
        tipo TEXT NOT NULL DEFAULT 'comanda',
        nome TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'aberta',
        aberta_em TEXT NOT NULL,
        fechada_em TEXT,
        desconto INTEGER NOT NULL DEFAULT 0,
        acrescimo INTEGER NOT NULL DEFAULT 0,
        observacao TEXT,
        caixa_id INTEGER REFERENCES caixas(id)
    );
    CREATE INDEX ix_vendas_status ON vendas(status);
    CREATE INDEX ix_vendas_fechada ON vendas(fechada_em);

    -- embalagem 'un' ou 'cx'; fator = unidades que saem do estoque por embalagem vendida.
    -- preco_unit e custo_unit são por embalagem vendida.
    CREATE TABLE venda_itens (
        id INTEGER PRIMARY KEY,
        venda_id INTEGER NOT NULL REFERENCES vendas(id),
        produto_id INTEGER NOT NULL REFERENCES produtos(id),
        descricao TEXT NOT NULL,
        embalagem TEXT NOT NULL DEFAULT 'un',
        fator INTEGER NOT NULL DEFAULT 1,
        quantidade REAL NOT NULL,
        preco_unit INTEGER NOT NULL,
        custo_unit INTEGER NOT NULL,
        adicionado_em TEXT NOT NULL
    );
    CREATE INDEX ix_venda_itens_venda ON venda_itens(venda_id);

    CREATE TABLE pagamentos (
        id INTEGER PRIMARY KEY,
        venda_id INTEGER NOT NULL REFERENCES vendas(id),
        caixa_id INTEGER REFERENCES caixas(id),
        data TEXT NOT NULL,
        forma TEXT NOT NULL,
        valor INTEGER NOT NULL,
        troco INTEGER NOT NULL DEFAULT 0,
        taxa INTEGER NOT NULL DEFAULT 0,
        cliente TEXT,
        estornado INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX ix_pagamentos_venda ON pagamentos(venda_id);
    CREATE INDEX ix_pagamentos_caixa ON pagamentos(caixa_id);

    CREATE TABLE despesas (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        categoria TEXT NOT NULL,
        descricao TEXT,
        valor INTEGER NOT NULL,
        caixa_id INTEGER REFERENCES caixas(id),
        criado_em TEXT NOT NULL
    );
    CREATE INDEX ix_despesas_data ON despesas(data);

    -- Contas de todo mês (aluguel, luz, salários). Entram no lucro proporcionais aos dias do período.
    CREATE TABLE custos_fixos (
        id INTEGER PRIMARY KEY,
        descricao TEXT NOT NULL,
        valor INTEGER NOT NULL,
        ativo INTEGER NOT NULL DEFAULT 1
    );

    CREATE VIEW v_itens AS
        SELECT i.*,
               CAST(ROUND(i.quantidade * i.preco_unit) AS INTEGER) AS total,
               CAST(ROUND(i.quantidade * i.custo_unit) AS INTEGER) AS custo_total
        FROM venda_itens i;

    CREATE VIEW v_vendas AS
        SELECT x.*,
               x.subtotal - x.desconto + x.acrescimo AS total,
               x.subtotal - x.desconto + x.acrescimo - x.pago AS restante
        FROM (
            SELECT v.*,
                   COALESCE((SELECT SUM(total) FROM v_itens i WHERE i.venda_id = v.id), 0) AS subtotal,
                   COALESCE((SELECT SUM(custo_total) FROM v_itens i WHERE i.venda_id = v.id), 0) AS custo,
                   COALESCE((SELECT SUM(quantidade) FROM venda_itens i WHERE i.venda_id = v.id), 0) AS qtd_itens,
                   COALESCE((SELECT SUM(valor) FROM pagamentos p
                             WHERE p.venda_id = v.id AND p.estornado = 0), 0) AS pago
            FROM vendas v
        ) x;
    """,
    """
    CREATE TABLE usuarios (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL,
        usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
        senha TEXT NOT NULL,
        perfil TEXT NOT NULL DEFAULT 'funcionario',
        ativo INTEGER NOT NULL DEFAULT 1,
        criado_em TEXT NOT NULL
    );

    -- Trilha do que foi feito e por quem (cancelamento, desconto, pagamento desfeito, preço alterado...).
    CREATE TABLE registro (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        usuario_id INTEGER,
        usuario TEXT,
        acao TEXT NOT NULL,
        detalhe TEXT,
        venda_id INTEGER
    );
    CREATE INDEX ix_registro_data ON registro(data);

    CREATE TABLE bairros (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
        taxa INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE clientes (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL,
        telefone TEXT,
        endereco TEXT,
        bairro_id INTEGER REFERENCES bairros(id),
        limite_fiado INTEGER NOT NULL DEFAULT 0,
        observacao TEXT,
        ativo INTEGER NOT NULL DEFAULT 1,
        criado_em TEXT NOT NULL
    );

    -- Cliente pagando o que devia no fiado. Entra no caixa do dia em que pagou.
    CREATE TABLE recebimentos_fiado (
        id INTEGER PRIMARY KEY,
        cliente_id INTEGER NOT NULL REFERENCES clientes(id),
        caixa_id INTEGER REFERENCES caixas(id),
        data TEXT NOT NULL,
        forma TEXT NOT NULL,
        valor INTEGER NOT NULL,
        taxa INTEGER NOT NULL DEFAULT 0,
        usuario_id INTEGER,
        estornado INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX ix_recfiado_cliente ON recebimentos_fiado(cliente_id);

    -- Cascos, engradados e garrafões emprestados. quantidade > 0: saiu com o cliente; < 0: voltou.
    CREATE TABLE vasilhames (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
        valor INTEGER NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE vasilhame_movimentos (
        id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        cliente_id INTEGER NOT NULL REFERENCES clientes(id),
        vasilhame_id INTEGER NOT NULL REFERENCES vasilhames(id),
        quantidade REAL NOT NULL,
        venda_id INTEGER,
        usuario_id INTEGER,
        observacao TEXT
    );
    CREATE INDEX ix_vasmov_cliente ON vasilhame_movimentos(cliente_id);

    -- Canais de venda por aplicativo (iFood, Zé Delivery). comissao e ajuste em %.
    CREATE TABLE canais (
        id INTEGER PRIMARY KEY,
        nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
        comissao REAL NOT NULL DEFAULT 0,
        ajuste REAL NOT NULL DEFAULT 0,
        ativo INTEGER NOT NULL DEFAULT 1
    );

    -- Boletos e contas com vencimento. categoria vazia = compra de mercadoria (não vira despesa).
    CREATE TABLE contas_pagar (
        id INTEGER PRIMARY KEY,
        descricao TEXT NOT NULL,
        fornecedor TEXT,
        categoria TEXT,
        vencimento TEXT NOT NULL,
        valor INTEGER NOT NULL,
        compra_id INTEGER REFERENCES compras(id),
        paga_em TEXT,
        despesa_id INTEGER,
        criado_em TEXT NOT NULL
    );
    CREATE INDEX ix_contas_venc ON contas_pagar(vencimento);

    ALTER TABLE produtos ADD COLUMN vasilhame_id INTEGER REFERENCES vasilhames(id);
    ALTER TABLE produtos ADD COLUMN margem REAL;
    ALTER TABLE categorias ADD COLUMN margem REAL;

    ALTER TABLE vendas ADD COLUMN usuario_id INTEGER;
    ALTER TABLE vendas ADD COLUMN cliente_id INTEGER REFERENCES clientes(id);
    ALTER TABLE vendas ADD COLUMN canal_id INTEGER REFERENCES canais(id);
    ALTER TABLE vendas ADD COLUMN endereco TEXT;
    ALTER TABLE vendas ADD COLUMN bairro_id INTEGER REFERENCES bairros(id);
    ALTER TABLE vendas ADD COLUMN entrega_status TEXT;
    ALTER TABLE vendas ADD COLUMN entregador TEXT;
    ALTER TABLE vendas ADD COLUMN cancelada_em TEXT;
    ALTER TABLE vendas ADD COLUMN cancelada_por INTEGER;

    ALTER TABLE pagamentos ADD COLUMN usuario_id INTEGER;
    ALTER TABLE pagamentos ADD COLUMN cliente_id INTEGER REFERENCES clientes(id);
    ALTER TABLE pagamentos ADD COLUMN estornado_em TEXT;
    ALTER TABLE pagamentos ADD COLUMN estornado_por INTEGER;
    ALTER TABLE pagamentos ADD COLUMN devolvido INTEGER NOT NULL DEFAULT 0;

    ALTER TABLE caixas ADD COLUMN aberto_por INTEGER;
    ALTER TABLE caixas ADD COLUMN fechado_por INTEGER;
    ALTER TABLE caixa_movimentos ADD COLUMN usuario_id INTEGER;
    ALTER TABLE caixa_movimentos ADD COLUMN forma TEXT;
    ALTER TABLE movimentos ADD COLUMN usuario_id INTEGER;
    ALTER TABLE despesas ADD COLUMN usuario_id INTEGER;
    ALTER TABLE compras ADD COLUMN usuario_id INTEGER;
    ALTER TABLE compra_itens ADD COLUMN validade TEXT;

    -- Custo fixo com vigência: mudar o aluguel hoje não mexe no lucro dos meses passados.
    ALTER TABLE custos_fixos ADD COLUMN desde TEXT;
    ALTER TABLE custos_fixos ADD COLUMN ate TEXT;

    -- Fiado antigo (só o nome escrito) vira cliente cadastrado.
    INSERT INTO clientes (nome, criado_em)
        SELECT TRIM(cliente), MIN(data) FROM pagamentos
        WHERE forma = 'fiado' AND TRIM(COALESCE(cliente, '')) != ''
        GROUP BY LOWER(TRIM(cliente));
    UPDATE pagamentos SET cliente_id = (SELECT c.id FROM clientes c
                                        WHERE LOWER(c.nome) = LOWER(TRIM(pagamentos.cliente)))
        WHERE forma = 'fiado';

    DROP VIEW v_vendas;
    DROP VIEW v_itens;
    CREATE VIEW v_itens AS
        SELECT i.*,
               CAST(ROUND(i.quantidade * i.preco_unit) AS INTEGER) AS total,
               CAST(ROUND(i.quantidade * i.custo_unit) AS INTEGER) AS custo_total
        FROM venda_itens i;
    CREATE VIEW v_vendas AS
        SELECT x.*,
               x.subtotal - x.desconto + x.acrescimo AS total,
               x.subtotal - x.desconto + x.acrescimo - x.pago AS restante
        FROM (
            SELECT v.*,
                   COALESCE((SELECT SUM(total) FROM v_itens i WHERE i.venda_id = v.id), 0) AS subtotal,
                   COALESCE((SELECT SUM(custo_total) FROM v_itens i WHERE i.venda_id = v.id), 0) AS custo,
                   COALESCE((SELECT SUM(quantidade) FROM venda_itens i WHERE i.venda_id = v.id), 0) AS qtd_itens,
                   COALESCE((SELECT SUM(valor) FROM pagamentos p
                             WHERE p.venda_id = v.id AND p.estornado = 0), 0) AS pago
            FROM vendas v
        ) x;
    """,
]


class Banco:
    def __init__(self, caminho):
        self.caminho = caminho
        self.trava = threading.RLock()
        self.con = sqlite3.connect(caminho, check_same_thread=False, isolation_level=None)
        self.con.row_factory = sqlite3.Row
        self.con.create_function("norm", 1, normalizar, deterministic=True)
        self.con.execute("PRAGMA foreign_keys = ON")
        self.con.execute("PRAGMA journal_mode = WAL")
        self._migrar()

    def _migrar(self):
        versao = self.con.execute("PRAGMA user_version").fetchone()[0]
        for i, sql in enumerate(MIGRACOES[versao:], start=versao + 1):
            with self.transacao():
                for comando in _comandos(sql):
                    self.con.execute(comando)
                self.con.execute(f"PRAGMA user_version = {i}")
        with self.transacao():
            for chave, valor in CONFIG_PADRAO.items():
                self.con.execute("INSERT OR IGNORE INTO config (chave, valor) VALUES (?, ?)", (chave, valor))

    @contextlib.contextmanager
    def transacao(self):
        with self.trava:
            if self.con.in_transaction:
                yield self
                return
            self.con.execute("BEGIN IMMEDIATE")
            try:
                yield self
            except BaseException:
                self.con.execute("ROLLBACK")
                raise
            else:
                self.con.execute("COMMIT")

    def exec(self, sql, *args):
        with self.trava:
            return self.con.execute(sql, args)

    def um(self, sql, *args):
        with self.trava:
            linha = self.con.execute(sql, args).fetchone()
        return dict(linha) if linha else None

    def todos(self, sql, *args):
        with self.trava:
            return [dict(r) for r in self.con.execute(sql, args).fetchall()]

    def valor(self, sql, *args):
        with self.trava:
            linha = self.con.execute(sql, args).fetchone()
        return linha[0] if linha else None

    def copiar_para(self, destino):
        """Cópia consistente do banco (funciona com o programa aberto)."""
        with self.trava:
            alvo = sqlite3.connect(destino)
            try:
                self.con.backup(alvo)
            finally:
                alvo.close()

    def backup_automatico(self, pasta, intervalo_horas=12, manter=30):
        os.makedirs(pasta, exist_ok=True)
        copias = sorted(f for f in os.listdir(pasta) if f.startswith("gelae-") and f.endswith(".db"))
        if copias:
            ultima = os.path.getmtime(os.path.join(pasta, copias[-1]))
            if (datetime.datetime.now().timestamp() - ultima) < intervalo_horas * 3600:
                return None
        nome = os.path.join(pasta, "gelae-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + ".db")
        self.copiar_para(nome)
        for antiga in copias[: max(0, len(copias) + 1 - manter)]:
            with contextlib.suppress(OSError):
                os.remove(os.path.join(pasta, antiga))
        return nome

    def copiar_para_pasta(self, pasta):
        """Cópia avulsa numa pasta escolhida (pen drive, outra unidade). Devolve o caminho."""
        os.makedirs(pasta, exist_ok=True)
        nome = os.path.join(pasta, "gelae-" + datetime.datetime.now().strftime("%Y%m%d-%H%M%S") + ".db")
        self.copiar_para(nome)
        return nome

    def fechar(self):
        with self.trava:
            self.con.close()


def _comandos(script):
    """Divide um script SQL em comandos (o sqlite3.execute só roda um por vez)."""
    comandos, atual = [], ""
    for linha in script.splitlines(keepends=True):
        if linha.strip().startswith("--"):
            continue
        atual += linha
        if sqlite3.complete_statement(atual):
            if atual.strip():
                comandos.append(atual.strip())
            atual = ""
    if atual.strip():
        comandos.append(atual.strip())
    return comandos


def copiar_arquivo(origem, destino):
    shutil.copy2(origem, destino)
