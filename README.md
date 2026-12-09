# Gelaê

Sistema do depósito de bebidas Gelaê - Cidade Alta: comandas, balcão, entregas, estoque, caixa, fiado, contas, preços
e lucro. Roda no computador do depósito, sem internet.

## Instalar no computador do depósito
1. Em **Releases** deste repositório, baixe `Instalar-Gelae-<versão>.exe` e copie para o pen drive.
2. No computador do depósito, dê dois cliques no arquivo. Não pede senha de administrador.
   Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações** e em **Executar assim mesmo**.
3. Abra pelo ícone **Gelaê** na área de trabalho.
4. Deixe a impressora térmica como **impressora padrão** do Windows.

Atualizar = instalar a versão nova por cima. Os dados ficam em `%LOCALAPPDATA%\Gelae` e não são apagados.

## Primeira vez que abre
1. O sistema pede para criar o **dono**: nome, usuário e senha. Guarde essa senha: só o dono vê custo e lucro.
2. **Ajustes > Loja**: nome e endereço que saem no cupom. **Ajustes > Regras**: taxas da maquininha e desconto máximo
   do funcionário.
3. **Ajustes > Usuários**: crie um usuário para cada funcionário.
4. **Ajustes > Entrega**: bairros com a taxa de cada um, e os tipos de casco.
5. **Ajustes > Cópia**: escolha uma segunda pasta (pen drive) para a cópia de segurança.
6. **Produtos**: cadastre cada produto com custo, preço e, se vende fardo, quantas unidades vêm nele.
7. **Estoque > Entrada**: lance o que tem na loja hoje.
8. **Contas e despesas > Custos fixos**: aluguel, luz, salários. É isso que faz o lucro sair certo.
9. **Preços > Aplicativos**: a comissão do iFood e do Zé Delivery. O sistema mostra quanto subir o preço de lá para
   sobrar o mesmo que no balcão.

## Dia a dia no balcão
| Para | Faça |
|---|---|
| Começar o dia | **Caixa** > abrir, contando o dinheiro da gaveta |
| Vender no balcão | `F3`, digite o nome do produto, clique na unidade ou no fardo, `F4` para receber |
| Abrir comanda (mesa ou nome) | `F2` |
| Receber | `F4`, escolha a forma (teclas 1 a 5). Dá para receber em partes |
| Vender fiado | na hora de receber, escolha **Fiado** e o cliente |
| Entrega | botão **Entrega**: cliente, bairro e a taxa entra sozinha |
| Venda de aplicativo | receba como **Aplicativo** e escolha iFood ou Zé Delivery |
| Tirar dinheiro da gaveta | **Caixa** > sangria |
| Fechar o dia | **Caixa** > fechar, contando a gaveta. A diferença aparece só para o dono |
| Fechar janela | `Esc` |

## Para o dono
- **Lucro**: quanto sobrou no período, por canal (balcão, iFood, Zé Delivery), por atendente, por dia e por produto.
- **Preços**: preço sugerido de cada produto e os que estão dando pouca margem.
- **Clientes e fiado**: quem deve, cobrança pelo WhatsApp, cascos emprestados.
- **Estoque > Comprar**: o que está acabando. **Validade**: o que está para vencer.
- **Contas e despesas**: contas a pagar com vencimento.
- **Ajustes > Registro**: quem cancelou, deu desconto ou mexeu em preço e estoque.

## Testar no tablet ou no celular
O programa do depósito é o `.exe` (Windows). Para conhecer e testar as telas num tablet ou celular, abra
https://thcruz92-eng.github.io/Gela-/ no Chrome e escolha **Adicionar à tela inicial**. É o mesmo programa rodando
dentro do navegador; os dados ficam só naquele aparelho e não saem no cupom da térmica. Serve para teste, não para a loja.

Para atualizar essa versão: `python tablet/gerar.py <pasta>` e enviar a pasta para o ramo `gh-pages`.

## Desenvolver
Python 3.10+ sem dependências.
```
python main.py                    # abre o sistema
python -m unittest discover -s tests
```
Arquitetura e regras em [CLAUDE.md](CLAUDE.md).
