import csv
import html
import json
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from soundcloud import SoundCloud

client = SoundCloud()

# Planilha de RESPOSTAS do formulario de inscricao, lida como CSV.
# Precisa estar compartilhada como "Qualquer pessoa com o link: Leitor",
# senao o export responde 401 e o script segue so com a lista do repo.
PLANILHA_ID = "1c0pOzRl8m3BIWH22vPHsy47qkC3DVxMiyNteQi7ECmA"
URL_DA_PLANILHA = f"https://docs.google.com/spreadsheets/d/{PLANILHA_ID}/export?format=csv"

# Planilha de RESPOSTAS do formulario de remocao ("Sair da Cena"), lida como
# CSV. Mesmo esquema da planilha de inscricao: compartilhar como
# "Qualquer pessoa com o link: Leitor". Enquanto estiver vazia, a contagem
# de remocoes pendentes fica desligada (o status.json nao ganha o campo).
# Passo manual: no formulario de remocao, ligar as respostas a uma planilha
# nova (Respostas > Vincular ao Planilhas) e colar o ID dela aqui.
PLANILHA_REMOCAO_ID = ""
URL_DA_PLANILHA_REMOCAO = f"https://docs.google.com/spreadsheets/d/{PLANILHA_REMOCAO_ID}/export?format=csv"

# Planilha de RESPOSTAS do formulario de eventos ("Enviar evento"), lida
# como CSV. Mesmo esquema das outras planilhas: compartilhar como
# "Qualquer pessoa com o link: Leitor". Enquanto estiver vazia, a contagem
# de eventos pendentes fica desligada (o status.json nao ganha o campo).
# Passo manual: no formulario de eventos, ligar as respostas a uma planilha
# nova (Respostas > Vincular ao Planilhas) e colar o ID dela aqui.
PLANILHA_EVENTOS_ID = ""
URL_DA_PLANILHA_EVENTOS = f"https://docs.google.com/spreadsheets/d/{PLANILHA_EVENTOS_ID}/export?format=csv"


# Perfis removidos a pedido do proprio artista: nunca voltam a vitrine,
# nem se alguem inscrever o perfil de novo no formulario/planilha.
# Chave no formato de normalizar(): sem "https://", minusculo.
# DK — https://soundcloud.com/dksoundresearch — removido a pedido do artista em 04/12/2026.
# b0n — https://soundcloud.com/b0nmusiq — removido a pedido em 15/12/2026.
PERFIS_EXCLUIDOS = {"soundcloud.com/dksoundresearch", "soundcloud.com/b0nmusiq"}

# Lista fixa versionada no repo. As inscricoes do formulario entram somadas a ela.
ARQUIVO_BASE = "artistas.txt"

SAIDA = "vitrine.json"

# Endereco publico do site (dominio proprio).
SITE_URL = "https://cenablumenau.com.br/"

# Pasta das paginas estaticas por artista (artista/<slug>/index.html).
DIR_ARTISTAS = "artista"

# Quando/como a coleta rodou, para a pagina poder dizer "varrida ha 2 horas"
# em vez de deixar o visitante achar que o site travou.
STATUS = "status.json"

# Uma linha por execucao com novidade. E o registro que a pagina de saude le
# para responder "quando quebrou?" e "quando entrou gente nova?".
HISTORICO = "historico.json"
TETO_HISTORICO = 200

PAGINA_HTML = "index.html"

# O roster e a lista para buscador entram no HTML entre marcadores, gravados
# a cada coleta. Sao conteudo estatico: existem antes do JavaScript rodar,
# entao buscador e leitor de tela veem os artistas mesmo sem executar script.
MARCA_ROSTER = ("<!-- ROSTER:INICIO -->", "<!-- ROSTER:FIM -->")
MARCA_INDICE = ("<!-- INDICE:INICIO -->", "<!-- INDICE:FIM -->")
# JSON-LD estruturado da cena, gravado entre marcadores no <head> do
# index.html. Gerado a cada coleta a partir do vitrine.json, entao nunca
# fica desatualizado quando entra artista ou faixa nova.
MARCA_JSONLD = ("<!-- SEO-LD:INICIO -->", "<!-- SEO-LD:FIM -->")
# Agenda estatica: eventos futuros de eventos.json em HTML (visivel sem
# JavaScript) e um JSON-LD Event por evento, gravados a cada coleta.
MARCA_AGENDA = ("<!-- AGENDA:INICIO -->", "<!-- AGENDA:FIM -->")
MARCA_AGENDA_JSONLD = ("<!-- AGENDA-LD:INICIO -->", "<!-- AGENDA-LD:FIM -->")
# Pop-up da home (CSS + HTML + JS), gravado entre marcadores a cada coleta.
# Editar popup_home_html() para trocar o pop-up; a data-limite (FIM) e a
# chave de sessao (CHAVE) ficam no proprio JavaScript do bloco.
MARCA_POPUP = ("<!-- POPUP:INICIO -->", "<!-- POPUP:FIM -->")
# Indice estatico de artistas no artista.html: links para cada
# /artista/<slug>/ atual, regravados a cada coleta.
MARCA_INDICE_ARTISTAS = ("<!-- ARTISTAS:INICIO -->", "<!-- ARTISTAS:FIM -->")
PAGINA_ARTISTAS = "artista.html"


def aviso(titulo, texto):
    """Annotation de aviso: aparece no resumo da execucao no GitHub Actions."""
    print(f"::warning title={titulo}::{texto}")


def erro(texto):
    """Annotation de erro: destaca a linha no resumo da execucao."""
    print(f"::error::{texto}")

# Mesmo numero de vagas para todo mundo: quem sobe mais musica nao ganha
# mais espaco na vitrine por isso. 0 desliga o teto.
FAIXAS_POR_ARTISTA = 5

# Tamanho de pagina da API do SoundCloud. ATENCAO: o `limit` do
# get_user_tracks NAO limita o total - ele e o tamanho da pagina, e o
# gerador pagina o perfil inteiro. Quem corta de verdade e o
# FAIXAS_POR_ARTISTA, aplicado depois de ordenar por data.
PAGINA_SOUNDCLOUD = 50


def limpar_url(url):
    """Devolve uma URL de perfil que o resolve() aceite.

    O resolve() do SoundCloud EXIGE o esquema: 'soundcloud.com/artista'
    devolve None em silencio, so 'https://soundcloud.com/artista' funciona.
    E quem preenche formulario cola sem https, com www., com m. de mobile e
    com parametro de rastreio na cola.
    """
    u = url.strip().strip('<>"\'')
    u = u.split("?")[0].split("#")[0].rstrip("/")
    u = re.sub(r"^https?://", "", u, flags=re.I)
    u = re.sub(r"^(www\.|m\.|mobile\.)", "", u, flags=re.I)
    return "https://" + u


def normalizar(url):
    """Chave de comparacao, pra nao repetir o mesmo perfil vindo de duas fontes."""
    return re.sub(r"^https://", "", limpar_url(url).lower())


# Hosts de link curto do SoundCloud. O botao "compartilhar" do app gera
# on.soundcloud.com/XXXX, e foi exatamente isso que a primeira inscricao real
# colou no formulario - o resolve() nao aceita, e o cadastro caiu no aviso.
HOSTS_CURTOS = ("on.soundcloud.com", "snd.sc")

NAVEGADOR = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
             "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


def parece_soundcloud(texto):
    t = texto.lower()
    return "soundcloud.com" in t or "snd.sc" in t


def expandir_curto(url):
    """Segue o redirecionamento de um link curto ate o perfil de verdade.

    on.soundcloud.com/XXXX -> https://soundcloud.com/artista?ref=clipboard&...
    O rastreio da cola e removido depois, pelo limpar_url.
    """
    if not any(h in url.lower() for h in HOSTS_CURTOS):
        return url

    try:
        req = urllib.request.Request(url, headers={"User-Agent": NAVEGADOR})
        with urllib.request.urlopen(req, timeout=25) as resp:
            destino = resp.geturl()
        print(f"  link curto expandido: {url} -> {destino}")
        return destino
    except Exception as e:
        aviso("Link curto nao expandiu", f"{url} -> {e}")
        return url


def extrair_url(linha):
    """Primeira celula da linha que contenha um perfil do SoundCloud.

    A planilha e a de respostas do formulario (Timestamp, Nome do artista,
    Link do perfil), entao a coluna do link nao e fixa: varre a linha inteira
    em vez de assumir a coluna A.
    """
    for celula in linha:
        if parece_soundcloud(celula):
            return celula.strip()
    return None


def perfis_da_planilha():
    resposta = urllib.request.urlopen(URL_DA_PLANILHA, timeout=30)
    linhas = resposta.read().decode("utf-8").splitlines()

    achados = []
    for i, linha in enumerate(csv.reader(linhas)):
        if i == 0:
            continue  # cabecalho da planilha de respostas

        url = extrair_url(linha)
        if url:
            achados.append(url)
        elif any(c.strip() for c in linha):
            # Inscricao preenchida sem link reconhecivel: avisa em vez de
            # descartar calado, pra dar pra falar com a pessoa.
            aviso("Inscricao sem link do SoundCloud", " | ".join(linha))
    return achados


def perfis_do_arquivo():
    if not os.path.exists(ARQUIVO_BASE):
        return []

    with open(ARQUIVO_BASE, encoding="utf-8") as f:
        return [linha.strip() for linha in f if parece_soundcloud(linha)]


def remocoes_pendentes():
    """Quantos pedidos de remocao aguardam aprovacao do Andre.

    So a CONTAGEM: o status.json e publico, entao nome e link do pedido nao
    vao parar la. Um pedido conta quando a linha tem um perfil do SoundCloud
    (o identificador do pedido). Pedidos de teste — nome comecando com TESTE
    — nao contam. Sem PLANILHA_REMOCAO_ID configurado, devolve None
    (contagem desligada) em vez de falhar a varredura.
    """
    if not PLANILHA_REMOCAO_ID:
        return None
    try:
        resposta = urllib.request.urlopen(URL_DA_PLANILHA_REMOCAO, timeout=30)
        linhas = resposta.read().decode("utf-8").splitlines()
    except Exception as e:
        aviso("Planilha de remocoes indisponivel", str(e))
        return None

    total = 0
    for i, linha in enumerate(csv.reader(linhas)):
        if i == 0:
            continue  # cabecalho da planilha de respostas
        # Colunas do formulario de remocao, na ordem das perguntas:
        # Carimbo, Nome artistico, Link do SoundCloud, Motivo.
        if len(linha) > 1 and linha[1].strip().lower().startswith("teste"):
            continue  # pedido de teste, nao e remocao real pendente
        if extrair_url(linha):
            total += 1
    return total


def eventos_pendentes():
    """Quantos eventos enviados aguardam aprovacao do Andre.

    So a CONTAGEM: o status.json e publico, entao nome da casa, titulo e
    contato do envio nao vao parar la. Um envio conta quando a linha tem
    nome da casa e data (os dois identificadores minimos do evento).
    Envios de teste — casa comecando com TESTE — nao contam. Sem
    PLANILHA_EVENTOS_ID configurado, devolve None (contagem desligada)
    em vez de falhar a varredura.
    """
    if not PLANILHA_EVENTOS_ID:
        return None
    try:
        resposta = urllib.request.urlopen(URL_DA_PLANILHA_EVENTOS, timeout=30)
        linhas = resposta.read().decode("utf-8").splitlines()
    except Exception as e:
        aviso("Planilha de eventos indisponivel", str(e))
        return None

    total = 0
    for i, linha in enumerate(csv.reader(linhas)):
        if i == 0:
            continue  # cabecalho da planilha de respostas
        # Colunas do formulario de eventos, na ordem das perguntas:
        # Carimbo, Nome da casa, Endereco, Titulo, Data, Hora inicio,
        # Hora fim, Lineup, Link de ingressos, Contato.
        if len(linha) > 1 and linha[1].strip().lower().startswith("teste"):
            continue  # envio de teste, nao e evento real pendente
        if len(linha) > 4 and linha[1].strip() and linha[4].strip():
            total += 1
    return total


def carregar_perfis():
    """Junta a lista do repo com as inscricoes do formulario, sem repetir perfil."""
    perfis, vistos = [], set()

    for origem, captador in (("repo", perfis_do_arquivo), ("formulario", perfis_da_planilha)):
        try:
            achados = captador()
        except Exception as e:
            aviso(f"Fonte de perfis indisponivel: {origem}", str(e))
            continue

        novos = 0
        for url in achados:
            # limpa antes de expandir (o urlopen precisa do esquema) e depois
            # de novo, pra tirar o rastreio que o link curto traz na cola
            limpa = limpar_url(expandir_curto(limpar_url(url)))
            chave = normalizar(limpa)
            if chave in PERFIS_EXCLUIDOS:
                print(f"ignorado (removido a pedido do artista): {limpa}")
                continue
            if chave and chave not in vistos:
                vistos.add(chave)
                perfis.append(limpa)
                novos += 1
        print(f"{origem}: {len(achados)} linhas com soundcloud.com, {novos} perfis novos.")

    return perfis


def estado_anterior():
    """Le a vitrine da execucao passada, ANTES de sobrescrever.

    E o que permite dizer "entrou artista novo" e "sairam N faixas novas" -
    sem isso o gerador nao tem com o que comparar.
    """
    faixas, artistas = set(), set()
    try:
        with open(SAIDA, encoding="utf-8") as f:
            for item in json.load(f):
                if item.get("url"):
                    faixas.add(item["url"])
                if item.get("artista"):
                    artistas.add(item["artista"])
    except Exception:
        pass  # primeira execucao, ou arquivo ilegivel: tudo conta como novo
    return faixas, artistas


def link_da_execucao():
    """URL da execucao no GitHub Actions, pra pagina de saude linkar o log."""
    repo = os.environ.get("GITHUB_REPOSITORY")
    run = os.environ.get("GITHUB_RUN_ID")
    servidor = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    return f"{servidor}/{repo}/actions/runs/{run}" if repo and run else ""


def gravar_status(vitrine, por_artista, perfis, falhas, novas_faixas, novos_artistas, remocoes=None, eventos=None):
    """Carimbo da coleta: alimenta o selo da vitrine e a pagina de saude."""
    dados = {
        # UTC com Z: a pagina converte para o fuso de quem abre.
        "atualizado_em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "faixas": len(vitrine),
        "artistas": len(por_artista),
        "perfis_consultados": len(perfis),
        # So a CONTAGEM, de proposito. O status.json e servido publicamente:
        # publicar o link de quem falhou expunha o perfil da pessoa numa
        # pagina aberta ao lado de "falhou". O link fica no log do Actions,
        # que e onde o mantenedor vai olhar de qualquer forma.
        "perfis_com_falha": len(falhas),
        "faixas_por_artista": FAIXAS_POR_ARTISTA,
        "novos_artistas": sorted(novos_artistas),
        "novas_faixas": [
            {"artista": f["artista"], "titulo": f["titulo"], "url": f["url"],
             "data": f.get("data", "")}
            for f in novas_faixas
        ],
        "execucao": link_da_execucao(),
    }
    # Contagem de pedidos de remocao pendentes, sem nomes nem links (o
    # status.json e publico). So entra quando a planilha de remocoes esta
    # ligada; sem ela, o campo nem existe.
    if remocoes is not None:
        dados["remocoes_pendentes"] = remocoes
    # Contagem de eventos enviados aguardando aprovacao, sem casa, titulo
    # nem contato (o status.json e publico). So entra quando a planilha de
    # eventos esta ligada; sem ela, o campo nem existe.
    if eventos is not None:
        dados["eventos_pendentes"] = eventos
    with open(STATUS, "w", encoding="utf-8") as f:
        json.dump(dados, f, indent=2, ensure_ascii=False)


def gravar_historico(vitrine, por_artista, falhas, novas_faixas, novos_artistas):
    """Uma linha por execucao, mais recente primeiro.

    E o "onde consultar" ao longo do tempo: da pra ver quando a vitrine
    cresceu, quando alguem entrou e quando um perfil comecou a falhar.
    """
    registro = {
        "em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "faixas": len(vitrine),
        "artistas": len(por_artista),
        "falhas": len(falhas),
        "novas_faixas": len(novas_faixas),
        "novos_artistas": sorted(novos_artistas),
        "execucao": link_da_execucao(),
    }

    historico = []
    try:
        with open(HISTORICO, encoding="utf-8") as f:
            anterior = json.load(f)
            if isinstance(anterior, list):
                historico = anterior
    except Exception:
        pass

    # Execucao sem novidade nenhuma nao merece linha: senao o historico vira
    # 365 registros identicos por ano e a informacao util se perde no meio.
    houve_novidade = novas_faixas or novos_artistas or falhas
    ultimo = historico[0] if historico else None
    mudou_o_quadro = not ultimo or ultimo.get("faixas") != registro["faixas"] \
        or ultimo.get("artistas") != registro["artistas"] \
        or ultimo.get("falhas") != registro["falhas"]

    if houve_novidade or mudou_o_quadro:
        historico.insert(0, registro)

    with open(HISTORICO, "w", encoding="utf-8") as f:
        json.dump(historico[:TETO_HISTORICO], f, indent=2, ensure_ascii=False)


def resumo_do_actions(por_artista, perfis, falhas, novas_faixas, novos_artistas, remocoes=None, eventos=None):
    """Tabela na pagina da execucao do GitHub Actions.

    O log cru tem tudo isso, mas informacao que da trabalho de achar e
    informacao que ninguem consulta. Aqui a justica da vitrine fica auditavel
    em dois cliques.
    """
    caminho = os.environ.get("GITHUB_STEP_SUMMARY")
    if not caminho:
        return

    teto = FAIXAS_POR_ARTISTA
    linhas = [
        "## Cena Blumenau varrida",
        "",
        f"**{sum(por_artista.values())} faixas** de **{len(por_artista)} artistas**, "
        f"em {len(perfis)} perfis consultados. Teto de {teto} faixas por artista.",
        "",
    ]

    # Novidade primeiro: e o que o Andre abre a pagina da execucao para saber.
    if novos_artistas:
        linhas += ["### Entrou artista novo", ""]
        linhas += [f"- **{n}**" for n in sorted(novos_artistas)]
        linhas += [""]

    if novas_faixas:
        linhas += [f"### {len(novas_faixas)} lancamentos novos nesta varredura", ""]
        linhas += [f"- [{f['titulo']}]({f['url']}) — {f['artista']}" for f in novas_faixas[:20]]
        if len(novas_faixas) > 20:
            linhas += [f"- ...e outros {len(novas_faixas) - 20}"]
        linhas += [""]

    if remocoes:
        linhas += [
            "### Remocoes aguardando aprovacao",
            "",
            f"- **{remocoes} pedido(s)** na planilha de remocoes. Nada e removido "
            "sozinho: confira se o SoundCloud do pedido bate com o artista "
            "cadastrado antes de remover (ver README, secao \"Sair da cena\").",
            "",
        ]

    if eventos:
        linhas += [
            "### Eventos aguardando aprovacao",
            "",
            f"- **{eventos} envio(s)** na planilha de eventos. Nada entra na agenda "
            "sozinho: confira se a casa e o evento sao legitimos e se a casa tem "
            "divulgar liberado em casas.json antes de adicionar a eventos.json "
            "(ver README, secao \"Enviar evento\").",
            "",
        ]

    linhas += [
        "### Faixas por artista",
        "",
        "| Artista | Faixas na vitrine | No teto |",
        "| --- | --: | :-: |",
    ]
    for artista, quantas in sorted(por_artista.items(), key=lambda kv: (-kv[1], kv[0])):
        linhas.append(f"| {artista} | {quantas} | {'sim' if quantas >= teto else '—'} |")

    if falhas:
        linhas += ["", "### Perfis que nao entraram", ""]
        linhas += [f"- `{u}`" for u in falhas]
        linhas += ["", "Confira se o link esta certo ou se a conta ainda existe."]
    else:
        linhas += ["", "Todos os perfis responderam."]

    with open(caminho, "a", encoding="utf-8") as f:
        f.write("\n".join(linhas) + "\n")


def _por_artista_ordenado(vitrine):
    """Um representante de cada artista, do lancamento mais novo para o mais velho."""
    vistos = {}
    for item in sorted(vitrine, key=lambda x: x["data"], reverse=True):
        vistos.setdefault(item["artista"], item)
    return list(vistos.values())


def duracao_iso(ms):
    """Milissegundos do SoundCloud -> duracao ISO 8601 (PT4M12S)."""
    try:
        s = int(ms or 0) // 1000
    except Exception:
        return ""
    if s <= 0:
        return ""
    h, resto = divmod(s, 3600)
    m, seg = divmod(resto, 60)
    dur = "PT"
    if h:
        dur += f"{h}H"
    if m:
        dur += f"{m}M"
    if seg or (not h and not m):
        dur += f"{seg}S"
    return dur


def slug_artista(nome):
    """Slug deterministico do nome do artista para /artista/<slug>/.

    Minusculas, sem acento, qualquer sequencia fora de [a-z0-9] vira um
    hifen, sem hifen nas pontas. Nao usa o slug do SoundCloud.
    """
    base = unicodedata.normalize("NFKD", nome or "")
    base = "".join(c for c in base if not unicodedata.combining(c))
    base = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")
    return base or "artista"


def slugs_de_artistas(nomes):
    """Mapa nome -> slug. Colisao ganha sufixo numerico (-2, -3, ...) em
    ordem alfabetica do nome, sempre o mesmo resultado para a mesma lista."""
    resultado, usados, lista = {}, set(), []
    for nome in nomes:
        if nome not in lista:
            lista.append(nome)
    for nome in sorted(lista, key=lambda n: (n.casefold(), n)):
        base = slug_artista(nome)
        slug, n = base, 2
        while slug in usados:
            slug = f"{base}-{n}"
            n += 1
        usados.add(slug)
        resultado[nome] = slug
    return resultado


def url_artista(nome, slugs=None):
    """URL publica da pagina estatica do artista: /artista/<slug>/."""
    slug = (slugs or {}).get(nome) or slug_artista(nome)
    return SITE_URL + "artista/" + slug + "/"


def gerar_json_ld(vitrine):
    """@graph com um MusicGroup por artista e um MusicRecording por faixa.

    So usa o que existe no vitrine.json: nome, perfil e avatar do SoundCloud,
    titulo, url, data e genero da faixa. Nada de bio, genero ou data inventada.
    """
    por_artista = {}
    for item in sorted(vitrine, key=lambda x: x["data"], reverse=True):
        por_artista.setdefault(item["artista"], []).append(item)

    slugs = slugs_de_artistas(list(por_artista))
    grafo = []
    for nome, faixas in sorted(por_artista.items(), key=lambda kv: kv[0].lower()):
        representante = faixas[0]
        grupo = {
            "@type": "MusicGroup",
            "name": nome,
            "url": url_artista(nome, slugs),
        }
        if representante.get("perfil"):
            grupo["sameAs"] = [representante["perfil"]]
        if representante.get("avatar"):
            grupo["image"] = representante["avatar"]
        generos = sorted({(f.get("genero") or "").strip() for f in faixas} - {""})
        if generos:
            grupo["genre"] = generos
        grafo.append(grupo)

        for f in faixas:
            rec = {
                "@type": "MusicRecording",
                "name": f["titulo"],
                "url": f["url"],
                "byArtist": {"@type": "MusicGroup", "name": nome},
            }
            if f.get("data") and f["data"] != "1970-01-01":
                rec["datePublished"] = f["data"]
            if (f.get("genero") or "").strip():
                rec["genre"] = f["genero"].strip()
            dur = duracao_iso(f.get("duracao"))
            if dur:
                rec["duration"] = dur
            grafo.append(rec)

    return ('<script type="application/ld+json">\n' +
            json.dumps({"@context": "https://schema.org", "@graph": grafo},
                       indent=2, ensure_ascii=False) +
            '\n</script>')


def injetar_no_html(vitrine):
    """Grava o roster e o indice de faixas dentro do index.html.

    Feito no HTML, e nao pelo JavaScript, para que os artistas existam na
    pagina antes de qualquer script rodar - e o unico jeito de buscador e
    leitor de tela verem quem toca aqui.
    """
    if not os.path.exists(PAGINA_HTML):
        aviso("index.html nao encontrado", "Roster e indice nao foram atualizados.")
        return

    with open(PAGINA_HTML, encoding="utf-8") as f:
        pagina = f.read()

    e = html.escape
    slugs = slugs_de_artistas([item["artista"] for item in vitrine])

    roster = []
    for item in _por_artista_ordenado(vitrine):
        nome, perfil, avatar = e(item["artista"]), e(item["perfil"]), e(item["avatar"])
        inicial = e(item["artista"][:1].upper())
        # Link interno pra pagina do artista (e o que o buscador segue); o
        # perfil do SoundCloud fica em data-soundcloud, usado pelo clique com
        # ctrl/cmd. Alt descritivo no avatar, que antes era vazio.
        foto = (f'<img class="avatar" src="{avatar}" alt="Foto de {nome}" loading="lazy" decoding="async" width="100" height="100">'
                if avatar else f'<span class="avatar avatar-vazio">{inicial}</span>')
        roster.append(
            f'<li><a class="roster-item" href="{e(url_artista(item["artista"], slugs))}" '
            f'data-artista="{nome}" data-soundcloud="{perfil}">{foto}<span>{nome}</span></a></li>'
        )

    indice = [f'<li><a href="{e(i["url"])}">{e(i["titulo"])} — {e(i["artista"])}</a></li>'
              for i in sorted(vitrine, key=lambda x: x["data"], reverse=True)]

    for (abre, fecha), conteudo in (
        (MARCA_ROSTER, "\n".join(roster)),
        (MARCA_INDICE, "\n".join(indice)),
        (MARCA_JSONLD, gerar_json_ld(vitrine)),
    ):
        i, j = pagina.find(abre), pagina.find(fecha)
        if i == -1 or j == -1 or j < i:
            aviso("Marcador ausente no index.html", f"{abre} ... {fecha}")
            continue
        pagina = pagina[:i + len(abre)] + "\n" + conteudo + "\n" + pagina[j:]

    with open(PAGINA_HTML, "w", encoding="utf-8", newline="\n") as f:
        f.write(pagina)


MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun",
                "jul", "ago", "set", "out", "nov", "dez"]

CSS_PAGINA_ARTISTA = """
  :root{
    --bg:#000000;--bg-2:#0a0a0a;--surface:#111111;--surface-2:#181818;
    --line:rgba(255,255,255,.14);--line-2:rgba(255,255,255,.30);
    --text:#f0f0f0;--muted:#a3a3ad;--muted-2:#8a8a96;
    --accent:#ff6a13;--accent-soft:rgba(255,106,19,.13);--accent-text:#ffb083;
    --radius:3px;--maxw:1240px;
    --font-display:'Space Grotesk',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
    --font-mono:'Space Mono',ui-monospace,'SF Mono',Menlo,monospace;
    --ease:cubic-bezier(.2,.7,.3,1);
  }
  *{box-sizing:border-box}
  html{-webkit-text-size-adjust:100%}
  body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-display);
    font-size:15px;line-height:1.55;-webkit-font-smoothing:antialiased;overflow-x:hidden}
  img{max-width:100%;display:block}
  a{color:inherit;text-decoration:none}
  ::selection{background:var(--accent);color:#000}
  .wrap{width:100%;max-width:var(--maxw);margin:0 auto;padding:0 20px}
  .nav{position:sticky;top:0;z-index:50;background:rgba(0,0,0,.92);border-bottom:1px solid var(--line)}
  .nav-in{display:flex;align-items:center;gap:20px;height:60px}
  .brand{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.02em;
    font-size:16px;white-space:nowrap;flex:0 0 auto}
  .brand-mark{width:30px;height:30px;background:var(--accent);color:#000;display:grid;
    place-items:center;font-size:17px;font-weight:700;border-radius:2px}
  .nav-links{display:flex;align-items:center;gap:18px;overflow-x:auto;scrollbar-width:none;
    flex:1;min-width:0}
  .nav-links::-webkit-scrollbar{display:none}
  .nav-link{font-family:var(--font-mono);font-size:12.5px;color:var(--muted);
    white-space:nowrap;padding:6px 0}
  .nav-link:hover{color:var(--text)}
  @media (max-width:720px){.nav-in{gap:12px}.nav .btn{padding:10px 14px;font-size:13px}}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;
    border:1px solid var(--line-2);background:var(--surface);padding:11px 18px;
    border-radius:2px;font-size:14px;font-weight:700;cursor:pointer;min-height:44px}
  .btn:hover{background:var(--surface-2);border-color:var(--text)}
  .btn-primary{background:var(--accent);border-color:var(--accent);color:#000}
  .btn-primary:hover{background:#ff7d33;border-color:#ff7d33}
  :focus-visible{outline:3px solid var(--accent);outline-offset:2px;border-radius:2px}
  .kicker{margin:0 0 8px;font-family:var(--font-mono);font-size:12px;font-weight:700;
    letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
  .section{padding:48px 0}
  .section-head{display:flex;align-items:flex-end;gap:16px;margin-bottom:24px}
  .section-head h2{margin:0;font-size:clamp(1.6rem,3.4vw,2.2rem);font-weight:700;
    letter-spacing:-.03em;text-transform:uppercase;line-height:1}
  .section-head p{margin:6px 0 0;color:var(--muted);font-size:13.5px}
  .rule{flex:1;height:1px;background:var(--line);margin-bottom:9px}
  .perfil{padding:48px 0 8px}
  .perfil-head{display:grid;grid-template-columns:150px minmax(0,1fr);gap:28px;align-items:start}
  @media (max-width:640px){.perfil-head{grid-template-columns:1fr;gap:18px}}
  .perfil-avatar{width:150px;height:150px;border-radius:3px;object-fit:cover;
    border:1px solid var(--line-2);background:#16161d}
  .perfil-avatar-vazio{width:150px;height:150px;border-radius:3px;display:grid;
    place-items:center;font-size:4rem;font-weight:700;background:#1d1d27;
    border:1px solid var(--line-2)}
  .perfil-nome{margin:6px 0 0;font-size:clamp(2.2rem,6vw,3.6rem);font-weight:700;
    letter-spacing:-.03em;line-height:1;text-transform:uppercase}
  .perfil-sub{margin:10px 0 0;color:var(--muted);font-size:15px;max-width:60ch}
  .perfil-acoes{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
  .generos{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px;list-style:none;padding:0}
  .generos li{font-family:var(--font-mono);font-size:12px;letter-spacing:.06em;
    border:1px solid var(--line-2);border-radius:2px;padding:6px 10px;color:var(--muted);
    background:var(--surface)}
  .stats{display:flex;flex-wrap:wrap;gap:12px 36px;margin-top:34px;padding-top:24px;
    border-top:1px solid var(--line)}
  .stat{min-width:132px}
  .stat b{display:block;font-size:clamp(1.6rem,3.4vw,2.1rem);font-weight:700;
    letter-spacing:-.03em;line-height:1.1;font-variant-numeric:tabular-nums}
  .stat i{font-style:normal;font-family:var(--font-mono);font-size:11px;letter-spacing:.1em;
    text-transform:uppercase;color:var(--muted-2)}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:20px}
  .card{border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;
    background:var(--surface);display:flex;flex-direction:column}
  .card:hover{border-color:var(--accent)}
  .art{position:relative;aspect-ratio:1;background:#16161d;overflow:hidden}
  .art img{width:100%;height:100%;object-fit:cover}
  .art-fallback{width:100%;height:100%;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(135deg,#16161d,#1d1d27);color:var(--accent)}
  .art-fallback b{font-size:3.2rem;font-weight:700;line-height:1;letter-spacing:-.04em}
  .card-body{padding:16px;display:flex;flex-direction:column;flex:1}
  .card-title{margin:0;font-size:15px;font-weight:700;line-height:1.35}
  .card-title a:hover{color:var(--accent-text)}
  .card-date{margin:6px 0 0;font-family:var(--font-mono);font-size:11.5px;letter-spacing:.04em;
    text-transform:uppercase;color:var(--muted-2)}
  .card-link{margin-top:auto;padding-top:14px;font-family:var(--font-mono);font-size:12.5px;
    color:var(--muted);border-bottom:1px solid transparent;align-self:flex-start}
  .card-link:hover{color:var(--text);border-color:var(--accent)}
  .breadcrumb{padding-top:22px;font-family:var(--font-mono);font-size:13px;font-weight:700;color:var(--muted)}
  .breadcrumb a{color:var(--muted);border-bottom:1px solid transparent}
  .breadcrumb a:hover{color:var(--text);border-color:var(--accent)}
  .breadcrumb span[aria-current]{color:var(--text)}
  .destaque{display:grid;grid-template-columns:200px minmax(0,1fr);gap:20px;align-items:center;
    border:1px solid var(--line);border-top:3px solid var(--accent);border-radius:var(--radius);
    background:var(--surface);padding:20px}
  @media (max-width:560px){.destaque{grid-template-columns:1fr}}
  .destaque .art{border-radius:2px}
  .destaque h3{margin:0;font-size:clamp(1.15rem,2.4vw,1.5rem);font-weight:700;
    letter-spacing:-.02em;line-height:1.2}
  .destaque h3 a:hover{color:var(--accent-text)}
  .destaque-meta{margin:8px 0 0;font-family:var(--font-mono);font-size:12px;letter-spacing:.04em;
    text-transform:uppercase;color:var(--muted-2)}
  .destaque-acoes{margin:16px 0 0}
  .predominantes{list-style:none;margin:0;padding:0;display:grid;gap:8px;max-width:60ch}
  .predominantes li{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;
    padding:10px 14px;border:1px solid var(--line);border-radius:2px;background:var(--surface)}
  .predominantes b{font-size:14.5px}
  .predominantes span{font-family:var(--font-mono);font-size:12px;color:var(--muted)}
  .outros-genero h3{margin:0 0 12px;font-family:var(--font-mono);font-size:12px;font-weight:700;
    letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
  .outros-genero + .outros-genero{margin-top:18px}
  .outros{display:flex;flex-wrap:wrap;gap:10px;list-style:none;margin:0;padding:0}
  .outros a{display:inline-flex;padding:9px 14px;border:1px solid var(--line);border-radius:2px;
    background:var(--surface);font-size:14px;font-weight:700}
  .outros a:hover{border-color:var(--accent);background:var(--surface-2)}
  .footer{border-top:1px solid var(--line);margin-top:52px;padding:30px 0 46px;
    color:var(--muted-2);font-size:13px}
  .footer-in{display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between}
  .footer a{color:var(--muted);border-bottom:1px solid transparent}
  .footer a:hover{color:var(--text);border-color:var(--accent)}
"""


def _data_curta(data):
    """'2026-11-25' -> '25 nov 2026' (mesmo formato do artista.html)."""
    try:
        a, m, d = str(data).split("-")
        return f"{int(d)} {MESES_CURTOS[int(m) - 1]} {a}"
    except Exception:
        return str(data or "")


def _duracao_mmss(ms):
    """Milissegundos -> 'm:ss' ou 'h:mm:ss' (mesmo formato do artista.html)."""
    try:
        s = round(int(ms or 0) / 1000)
    except Exception:
        return ""
    if s <= 0:
        return ""
    h, r = divmod(s, 3600)
    m, seg = divmod(r, 60)
    return f"{h}:{m:02d}:{seg:02d}" if h > 0 else f"{m}:{seg:02d}"


def _datas_de_lancamento(faixas):
    """Datas validas das faixas ('YYYY-MM-DD' e diferente de 1970-01-01),
    em ordem crescente. Faixa sem data fica de fora: lacuna nao vira data."""
    datas = [(f.get("data") or "") for f in faixas]
    return sorted(d for d in datas if d and d != "1970-01-01")


def _generos_com_contagem(faixas):
    """Generos citados nas faixas, com a contagem de faixas em cada um.

    Agrupa so por caixa e espaco (o mesmo genero escrito com outra caixa nao
    vira dois), mantem a grafia mais frequente como rotulo e nao completa
    nada: faixa sem genero nao entra. Devolve [(rotulo, chave, faixas)] por
    contagem decrescente, depois nome.
    """
    contagem, grafias = {}, {}
    for f in faixas:
        bruto = (f.get("genero") or "").strip()
        if not bruto:
            continue
        chave = bruto.casefold()
        contagem[chave] = contagem.get(chave, 0) + 1
        grafias.setdefault(chave, {})
        grafias[chave][bruto] = grafias[chave].get(bruto, 0) + 1
    itens = []
    for chave, n in contagem.items():
        rotulo = sorted(grafias[chave].items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
        itens.append((rotulo, chave, n))
    itens.sort(key=lambda t: (-t[2], t[1]))
    return itens


def _generos_predominantes(contagem):
    """Generos empatados no topo da contagem (os mais frequentes das faixas).
    Lista vazia quando nenhuma faixa informa genero — sem chute."""
    if not contagem:
        return []
    teto = contagem[0][2]
    return [item for item in contagem if item[2] == teto]


def _outros_por_genero(nome, faixas, por_artista):
    """Generos deste artista que pelo menos outro artista da cena tambem usa.

    Chave = genero em caixa baixa, mesma regra da contagem. DK e b0n nem
    entram porque por_artista vem de _artistas_com_paginas(). Devolve
    [(rotulo, [outros artistas em ordem alfabetica])] na ordem da contagem
    deste artista; genero sem outro artista fica de fora (sem secao vazia).
    """
    outros = {}
    for outro, lista in (por_artista or {}).items():
        if outro == nome:
            continue
        outros[outro] = {(f.get("genero") or "").strip().casefold()
                          for f in lista if (f.get("genero") or "").strip()}
    resultado = []
    for rotulo, chave, _ in _generos_com_contagem(faixas):
        parceiros = sorted((outro for outro, chaves in outros.items() if chave in chaves),
                           key=lambda n: n.casefold())
        if parceiros:
            resultado.append((rotulo, parceiros))
    return resultado


def _artistas_com_paginas(vitrine):
    """Agrupa as faixas por artista, por data mais recente primeiro.

    Exclui qualquer perfil de PERFIS_EXCLUIDOS (DK, b0n) e faixa sem URL.
    """
    por_artista = {}
    for item in vitrine:
        if not item.get("url"):
            continue
        nome = (item.get("artista") or "").strip()
        if not nome:
            continue
        if normalizar(item.get("perfil") or "") in PERFIS_EXCLUIDOS:
            continue
        por_artista.setdefault(nome, []).append(item)
    for nome in por_artista:
        por_artista[nome].sort(
            key=lambda f: (f.get("data") or "", f.get("titulo") or ""), reverse=True)
    return por_artista


def _json_ld_artista(nome, slug, faixas):
    """MusicGroup do artista (com @id estavel) + BreadcrumbList + um
    MusicRecording por faixa, no mesmo padrao do gerar_json_ld da home.
    So usa o que existe no vitrine.json. O byArtist de cada faixa referencia
    o @id do MusicGroup; a trilha e Home -> Artistas -> Nome."""
    representante = faixas[0]
    url = url_artista(nome, {nome: slug})
    grupo_id = url + "#artista"
    grupo = {
        "@type": "MusicGroup",
        "@id": grupo_id,
        "name": nome,
        "url": url,
    }
    if representante.get("perfil"):
        grupo["sameAs"] = [representante["perfil"]]
    if representante.get("avatar"):
        grupo["image"] = representante["avatar"]
    generos = sorted({(f.get("genero") or "").strip() for f in faixas} - {""})
    if generos:
        grupo["genre"] = generos
    trilha = {
        "@type": "BreadcrumbList",
        "@id": url + "#breadcrumb",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE_URL},
            {"@type": "ListItem", "position": 2, "name": "Artistas",
             "item": SITE_URL + "artista.html"},
            {"@type": "ListItem", "position": 3, "name": nome, "item": url},
        ],
    }
    grafo = [grupo, trilha]
    for f in faixas:
        rec = {
            "@type": "MusicRecording",
            "name": f["titulo"],
            "url": f["url"],
            "byArtist": {"@id": grupo_id, "@type": "MusicGroup", "name": nome},
        }
        if f.get("data") and f["data"] != "1970-01-01":
            rec["datePublished"] = f["data"]
        if (f.get("genero") or "").strip():
            rec["genre"] = f["genero"].strip()
        dur = duracao_iso(f.get("duracao"))
        if dur:
            rec["duration"] = dur
        grafo.append(rec)
    corpo = json.dumps({"@context": "https://schema.org", "@graph": grafo},
                       indent=2, ensure_ascii=False).replace("</", "<\\/")
    return '<script type="application/ld+json">\n' + corpo + '\n</script>'


def gerar_pagina_artista(nome, slug, slugs, faixas, por_artista=None):
    """HTML completo e estatico da pagina /artista/<slug>/, sem JavaScript:
    nome, avatar, periodo, generos, destaque, faixas e links ficam no HTML.

    Todo texto novo e derivado so do vitrine.json (faixas, datas, generos e
    links); lacuna continua lacuna. por_artista e o mapa de todos os artistas
    com pagina (de _artistas_com_paginas), usado para achar quem compartilha
    genero.
    """
    e = html.escape
    url = url_artista(nome, slugs)
    n = len(faixas)
    representante = faixas[0]
    generos = sorted({(f.get("genero") or "").strip() for f in faixas} - {""})
    datas = _datas_de_lancamento(faixas)
    data_recente = _data_curta(datas[-1]) if datas else ""
    data_antiga = _data_curta(datas[0]) if datas else ""
    contagem_generos = _generos_com_contagem(faixas)
    predominantes = _generos_predominantes(contagem_generos)
    outros_genero = _outros_por_genero(nome, faixas, por_artista)

    titulo = f"{nome} — Cena Blumenau"
    descricao = (f"{nome} na Cena Blumenau: {n} "
                 f"{'faixa' if n == 1 else 'faixas'}")
    if predominantes:
        descricao += " de " + ", ".join(g[0] for g in predominantes)
    descricao += ", direto do SoundCloud."
    if datas:
        if data_antiga == data_recente:
            descricao += f" Lançamento em {data_recente}."
        else:
            descricao += f" Lançamentos de {data_antiga} a {data_recente}."
    descricao += f" Mais recente: {representante['titulo']}."
    if representante.get("avatar"):
        og_image = representante["avatar"]
    elif representante.get("capa"):
        og_image = representante["capa"]
    else:
        og_image = SITE_URL + "og.png"

    avatar = (f'<img class="perfil-avatar" src="{e(representante["avatar"])}" '
              f'alt="Foto de {e(nome)}" loading="lazy" decoding="async" width="100" height="100">'
              if representante.get("avatar")
              else f'<div class="perfil-avatar-vazio" aria-hidden="true">{e(nome[:1].upper())}</div>')

    sub = f"{n} {'faixa' if n == 1 else 'faixas'} na cena"
    if datas:
        if data_antiga == data_recente:
            sub += f" · lançamento em {data_recente}"
        else:
            sub += f" · lançamentos de {data_antiga} a {data_recente}"
    sub += "."

    generos_html = ""
    if generos:
        generos_html = ('<ul class="generos">' +
                        "".join(f"<li>{e(g)}</li>" for g in generos) + "</ul>")

    acoes = []
    if representante.get("perfil"):
        acoes.append(f'<a class="btn btn-primary" href="{e(representante["perfil"])}" '
                     f'target="_blank" rel="noopener">Ver no SoundCloud ↗</a>')
    acoes.append(f'<a class="btn" href="../../index.html?artista={e(quote(nome, safe=""))}">'
                 f'Ver só as faixas dele na cena</a>')

    stats = (
        f'<div class="stat"><b>{n}</b><i>{"faixa na cena" if n == 1 else "faixas na cena"}</i></div>'
    )
    if data_antiga and data_antiga != data_recente:
        stats += (f'<div class="stat"><b>{e(data_antiga)}</b>'
                  f'<i>lançamento mais antigo</i></div>')
    stats += (
        f'<div class="stat"><b>{e(data_recente or "—")}</b><i>lançamento mais recente</i></div>'
        f'<div class="stat"><b>{e(", ".join(generos) if generos else "—")}</b>'
        f'<i>{"gênero" if len(generos) == 1 else "gêneros"}</i></div>'
    )

    inicial = e((nome or "?").strip()[:1].upper() or "?")

    # Destaque: a faixa mais recente (faixas ja vem da mais recente pra mais
    # antiga), com o que o vitrine.json traz de capa, data, duracao e genero.
    if representante.get("capa"):
        capa_destaque = (f'<div class="art"><img src="{e(representante["capa"])}" '
                         f'alt="Capa de {e(representante["titulo"])}" '
                         'loading="lazy" decoding="async" width="100" height="100"></div>')
    else:
        capa_destaque = (f'<div class="art"><span class="art-fallback" aria-hidden="true">'
                         f'<b>{inicial}</b></span></div>')
    destaque_meta = []
    if representante.get("data") and representante["data"] != "1970-01-01":
        destaque_meta.append(_data_curta(representante["data"]))
    dur_destaque = _duracao_mmss(representante.get("duracao"))
    if dur_destaque:
        destaque_meta.append(dur_destaque)
    if (representante.get("genero") or "").strip():
        destaque_meta.append(representante["genero"].strip())
    destaque_html = (
        '  <section class="section" id="destaque">\n'
        '    <div class="wrap">\n'
        '      <div class="section-head">\n'
        '        <div>\n'
        '          <p class="kicker">Em destaque</p>\n'
        '          <h2>Último lançamento</h2>\n'
        '        </div>\n'
        '        <div class="rule"></div>\n'
        '      </div>\n'
        '      <article class="destaque">\n'
        f'        {capa_destaque}\n'
        '        <div>\n'
        f'          <h3><a href="{e(representante["url"])}" target="_blank" rel="noopener">'
        f'{e(representante["titulo"])} ↗</a></h3>\n'
        + (f'          <p class="destaque-meta">{e(" · ".join(destaque_meta))}</p>\n'
           if destaque_meta else "") +
        '          <p class="destaque-acoes">'
        f'<a class="btn btn-primary" href="{e(representante["url"])}" target="_blank" '
        'rel="noopener">Ouvir no SoundCloud ↗</a></p>\n'
        '        </div>\n'
        '      </article>\n'
        '    </div>\n'
        '  </section>\n'
    )

    # Generos predominantes: contagem por faixa, sem chute. Sem genero em
    # nenhuma faixa -> secao nao existe (lacuna continua lacuna).
    predominantes_html = ""
    if predominantes:
        itens_pred = "".join(
            f'<li><b>{e(rotulo)}</b><span>{qtd} de {n} '
            f'{"faixa" if n == 1 else "faixas"}</span></li>'
            for rotulo, _chave, qtd in predominantes)
        titulo_pred = ("Gênero predominante" if len(predominantes) == 1
                       else "Gêneros predominantes")
        predominantes_html = (
            '  <section class="section" id="generos-sec">\n'
            '    <div class="wrap">\n'
            '      <div class="section-head">\n'
            '        <div>\n'
            '          <p class="kicker">Do catálogo</p>\n'
            f'          <h2>{titulo_pred}</h2>\n'
            '        </div>\n'
            '        <div class="rule"></div>\n'
            '      </div>\n'
            f'      <ul class="predominantes">{itens_pred}</ul>\n'
            '    </div>\n'
            '  </section>\n'
        )

    # Outros artistas de <genero>: so generos que outro artista com pagina
    # tambem usa. Sem nenhum parceiro -> secao nao existe.
    outros_genero_html = ""
    if outros_genero:
        blocos = []
        for rotulo, parceiros in outros_genero:
            itens_parceiros = "".join(
                f'<li><a href="../{e(slugs[outro])}/">{e(outro)}</a></li>'
                for outro in parceiros)
            cabeca = ("" if len(outros_genero) == 1
                      else f'        <h3>Outros artistas de {e(rotulo)}</h3>\n')
            blocos.append(
                '      <div class="outros-genero">\n' + cabeca +
                f'        <ul class="outros">{itens_parceiros}</ul>\n'
                '      </div>\n')
        titulo_genero = ("Outros artistas de " + e(outros_genero[0][0])
                         if len(outros_genero) == 1
                         else "Outros artistas por gênero")
        outros_genero_html = (
            '  <section class="section" id="outros-genero">\n'
            '    <div class="wrap">\n'
            '      <div class="section-head">\n'
            '        <div>\n'
            '          <p class="kicker">Perto daqui</p>\n'
            f'          <h2>{titulo_genero}</h2>\n'
            '        </div>\n'
            '        <div class="rule"></div>\n'
            '      </div>\n'
            + "".join(blocos) +
            '    </div>\n'
            '  </section>\n'
        )

    cards = []
    for f in faixas:
        if f.get("capa"):
            arte = (f'<div class="art"><img src="{e(f["capa"])}" '
                    f'alt="Capa de {e(f["titulo"])}" loading="lazy" decoding="async" width="100" height="100"></div>')
        else:
            arte = (f'<div class="art"><span class="art-fallback" aria-hidden="true">'
                    f'<b>{inicial}</b></span></div>')
        meta = []
        if f.get("data") and f["data"] != "1970-01-01":
            meta.append(_data_curta(f["data"]))
        dur = _duracao_mmss(f.get("duracao"))
        if dur:
            meta.append(dur)
        if (f.get("genero") or "").strip():
            meta.append(f["genero"].strip())
        cards.append(
            '<article class="card">' + arte +
            '<div class="card-body">'
            f'<h3 class="card-title"><a href="{e(f["url"])}" target="_blank" '
            f'rel="noopener">{e(f["titulo"])}</a></h3>'
            + (f'<p class="card-date">{e(" · ".join(meta))}</p>' if meta else "") +
            f'<a class="card-link" href="{e(f["url"])}" target="_blank" '
            f'rel="noopener">Abrir no SoundCloud ↗</a>'
            '</div></article>'
        )

    outros = sorted((outro for outro in slugs if outro != nome), key=lambda x: x.casefold())
    outros_html = ""
    if outros:
        itens = "".join(
            f'<li><a href="../{e(slugs[outro])}/">{e(outro)}</a></li>'
            for outro in outros
        )
        outros_html = (
            '  <section class="section" id="outros-sec">\n'
            '    <div class="wrap">\n'
            '      <div class="section-head">\n'
            '        <div>\n'
            '          <p class="kicker">A crew</p>\n'
            '          <h2>Outros artistas</h2>\n'
            '        </div>\n'
            '        <div class="rule"></div>\n'
            '      </div>\n'
            f'      <ul class="outros">{itens}</ul>\n'
            '    </div>\n'
            '  </section>\n'
        )

    favicon = ("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' "
               "viewBox='0 0 100 100'><text y='.9em' font-size='90'>🎧</text></svg>")

    return (
        '<!DOCTYPE html>\n'
        '<html lang="pt-BR">\n'
        '<head>\n'
        '<meta charset="UTF-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        f'<title>{e(titulo)}</title>\n'
        f'<meta name="description" content="{e(descricao)}">\n'
        '<meta name="theme-color" content="#000000">\n'
        f'<link rel="canonical" href="{e(url)}">\n'
        '<meta property="og:type" content="profile">\n'
        '<meta property="og:site_name" content="Cena Blumenau">\n'
        f'<meta property="og:url" content="{e(url)}">\n'
        f'<meta property="og:title" content="{e(titulo)}">\n'
        f'<meta property="og:description" content="{e(descricao)}">\n'
        f'<meta property="og:image" content="{e(og_image)}">\n'
        '<meta name="twitter:card" content="summary_large_image">\n'
        f'<meta name="twitter:title" content="{e(titulo)}">\n'
        f'<meta name="twitter:description" content="{e(descricao)}">\n'
        f'<link rel="icon" type="image/svg+xml" href="{favicon}">\n'
        '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
        '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
        '<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700'
        '&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet">\n'
        f'<style>{CSS_PAGINA_ARTISTA}</style>\n'
        + _json_ld_artista(nome, slug, faixas) + '\n'
        '</head>\n'
        '<body>\n'
        '<nav class="nav" aria-label="Navegação principal">\n'
        '  <div class="wrap nav-in">\n'
        '    <a class="brand" href="../../index.html">\n'
        '      <span class="brand-mark" aria-hidden="true">C</span>\n'
        '      Cena Blumenau\n'
        '    </a>\n'
        '    <div class="nav-links">\n'
        '      <a class="nav-link" href="../../index.html#top10">Top 10</a>\n'
        '      <a class="nav-link" href="../../index.html#lancamentos">Lançamentos</a>\n'
        '      <a class="nav-link" href="../../index.html#roster-sec">Quem toca aqui</a>\n'
        '      <a class="nav-link" href="../../index.html#agenda">Agenda</a>\n'
        '    </div>\n'
        '    <a class="btn btn-primary" href="../../entrar.html">Entrar na cena</a>\n'
        '  </div>\n'
        '</nav>\n'
        '<main>\n'
        '  <nav class="breadcrumb wrap" aria-label="Trilha de navegação">\n'
        '    <a href="../../index.html">Home</a> <span aria-hidden="true">›</span> '
        '<a href="../../artista.html">Artistas</a> <span aria-hidden="true">›</span> '
        f'<span aria-current="page">{e(nome)}</span>\n'
        '  </nav>\n'
        '  <section class="section perfil" id="perfil">\n'
        '    <div class="wrap">\n'
        '      <div class="perfil-head">\n'
        f'        <div>{avatar}</div>\n'
        '        <div>\n'
        '          <p class="kicker">Perfil da cena</p>\n'
        f'          <h1 class="perfil-nome">{e(nome)}</h1>\n'
        f'          <p class="perfil-sub">{e(sub)}</p>\n'
        f'          {generos_html}\n'
        '          <div class="perfil-acoes">\n'
        f'            {chr(10).join("            " + a for a in acoes)}\n'
        '          </div>\n'
        '        </div>\n'
        '      </div>\n'
        f'      <div class="stats">{stats}</div>\n'
        '    </div>\n'
        '  </section>\n'
        + destaque_html +
        '  <section class="section" id="faixas-sec">\n'
        '    <div class="wrap">\n'
        '      <div class="section-head">\n'
        '        <div>\n'
        '          <p class="kicker">Na cena</p>\n'
        f'          <h2>Lançamentos de {e(nome)}</h2>\n'
        f'          <p>{n} {"faixa" if n == 1 else "faixas"}, da mais recente pra mais antiga.</p>\n'
        '        </div>\n'
        '        <div class="rule"></div>\n'
        '      </div>\n'
        '      <div class="grid">\n'
        + "\n".join("        " + c for c in cards) + '\n'
        '      </div>\n'
        '    </div>\n'
        '  </section>\n'
        + predominantes_html
        + outros_genero_html
        + outros_html +
        '</main>\n'
        '<footer class="footer">\n'
        '  <div class="wrap footer-in">\n'
        '    <span>Cena Blumenau — música da cena da região. Feito pela crew, pra crew.</span>\n'
        '    <span><a href="../../index.html">Voltar para a cena</a> · '
        '<a href="../../casas.html">Casas</a> · '
        '<a href="../../coletivos.html">Coletivos</a> · '
        '<a href="../../circuitos.html">Circuitos</a></span>\n'
        '  </div>\n'
        '</footer>\n'
        '</body>\n'
        '</html>\n'
    )


def gravar_paginas_de_artista(vitrine):
    """Escreve artista/<slug>/index.html para cada artista da vitrine.

    Reaproveita os dados ja coletados (sem requisicao extra). Pasta de
    artista que saiu da vitrine (ou entrou em PERFIS_EXCLUIDOS) e removida
    na mesma execucao: pagina orfa no ar e defeito.
    """
    por_artista = _artistas_com_paginas(vitrine)
    slugs = slugs_de_artistas(list(por_artista))
    os.makedirs(DIR_ARTISTAS, exist_ok=True)

    for nome in sorted(por_artista, key=lambda n: n.casefold()):
        pasta = os.path.join(DIR_ARTISTAS, slugs[nome])
        os.makedirs(pasta, exist_ok=True)
        pagina = gerar_pagina_artista(nome, slugs[nome], slugs, por_artista[nome],
                                      por_artista)
        with open(os.path.join(pasta, "index.html"), "w", encoding="utf-8", newline="\n") as f:
            f.write(pagina)

    atuais = set(slugs.values())
    for entrada in sorted(os.listdir(DIR_ARTISTAS)):
        caminho = os.path.join(DIR_ARTISTAS, entrada)
        if os.path.isdir(caminho) and entrada not in atuais:
            shutil.rmtree(caminho)
            print(f"Pagina removida (artista saiu da vitrine): {caminho}")

    return slugs


def indice_de_artistas_html(vitrine):
    """Lista estatica de links para as paginas /artista/<slug>/ atuais.

    Usa a mesma lista de quem ganha pagina (_artistas_com_paginas): DK e b0n
    ficam de fora, e o indice nunca aponta para pagina que nao existe.
    """
    e = html.escape
    por_artista = _artistas_com_paginas(vitrine)
    slugs = slugs_de_artistas(list(por_artista))
    itens = []
    for nome in sorted(por_artista, key=lambda n: n.casefold()):
        slug = e(slugs[nome], quote=True)
        itens.append(
            f'<li><a class="roster-item" href="artista/{slug}/">'
            f'<span>{e(nome)}</span></a></li>')
    return "\n".join(itens)


def gravar_indice_de_artistas(vitrine, pagina_path=PAGINA_ARTISTAS):
    """Grava a lista de artistas no artista.html, entre MARCA_INDICE_ARTISTAS.

    Mantem o indice (item 7.2) sincronizado com o vitrine.json a cada coleta:
    artista novo ganha link, artista que saiu perde. So reescreve o trecho
    entre o abre e o fecha; se o marcador sumir, avisa e nao mexe no resto.
    """
    with open(pagina_path, encoding="utf-8") as f:
        pagina = f.read()
    abre, fecha = MARCA_INDICE_ARTISTAS
    i, j = pagina.find(abre), pagina.find(fecha)
    if i == -1 or j == -1 or j < i:
        aviso("Marcador ausente no artista.html", f"{abre} ... {fecha}")
        return
    conteudo = indice_de_artistas_html(vitrine)
    pagina = pagina[:i + len(abre)] + "\n" + conteudo + "\n" + pagina[j:]
    with open(pagina_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(pagina)


def gravar_arquivos_de_busca(vitrine=None):
    """robots.txt e sitemap.xml. Higiene basica: sozinhos nao rendem nada,
    servem so para o buscador nao ter desculpa de nao achar a pagina.

    O sitemap lista as paginas indexaveis fixas (inclui enviar-evento.html)
    e uma URL estatica por artista (/artista/<slug>/), gerada por
    gravar_paginas_de_artista(), com lastmod da faixa mais recente dele.
    Ficam de fora: admin, saude, remover (fora do indice) e a 404.
    """
    hoje = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with open("robots.txt", "w", encoding="utf-8", newline="\n") as f:
        f.write("User-agent: *\nAllow: /\n\nSitemap: " + SITE_URL + "sitemap.xml\n")

    urls = [
        (SITE_URL, hoje, "daily"),
        (SITE_URL + "artista.html", hoje, "weekly"),
        (SITE_URL + "entrar.html", hoje, "monthly"),
        # Formulario publico de envio de evento: indexavel e linkado, entao
        # entra na lista fixa como as outras paginas de conteudo.
        (SITE_URL + "enviar-evento.html", hoje, "monthly"),
        # Mapa da cena: paginas estaticas de conteudo que dura (casas,
        # coletivos e circuitos). Entram na lista fixa senao a coleta
        # diaria reescreveria o sitemap sem elas.
        (SITE_URL + "casas.html", hoje, "monthly"),
        (SITE_URL + "coletivos.html", hoje, "monthly"),
        (SITE_URL + "circuitos.html", hoje, "monthly"),
    ]
    if vitrine:
        # Mesma lista de artistas que gravar_paginas_de_artista(): assim o
        # sitemap nunca aponta para pagina que nao existe (ou que e de
        # perfil excluido, como DK e b0n).
        por_artista = _artistas_com_paginas(vitrine)
        slugs = slugs_de_artistas(list(por_artista))
        ultimas = {}
        for item in vitrine:
            nome = (item.get("artista") or "").strip()
            if nome not in por_artista:
                continue
            data = item.get("data") or ""
            if data and data != "1970-01-01" and data > ultimas.get(nome, ""):
                ultimas[nome] = data
        for nome in sorted(por_artista, key=lambda n: n.casefold()):
            if nome in ultimas:
                urls.append((url_artista(nome, slugs), ultimas[nome], "weekly"))

    with open("sitemap.xml", "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n'
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for loc, lastmod, freq in urls:
            f.write(f"  <url>\n    <loc>{html.escape(loc)}</loc>\n"
                    f"    <lastmod>{lastmod}</lastmod>\n"
                    f"    <changefreq>{freq}</changefreq>\n  </url>\n")
        f.write("</urlset>\n")


def hoje_sao_paulo():
    """Data de hoje em America/Sao_Paulo. O Brasil nao tem mais horario de
    verao desde 2019, entao UTC-3 fixo e o fuso da agenda (sem depender de
    base tz no runner)."""
    return (datetime.now(timezone.utc) - timedelta(hours=3)).strftime("%Y-%m-%d")


def _normalizar_texto(valor):
    """Mesmo normalizarTexto do curadoria.js: minusculo, sem acento, so
    letras/numeros separados por espaco."""
    base = unicodedata.normalize("NFD", str(valor or ""))
    base = "".join(c for c in base if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", base.lower()).strip()


def resolver_casa(casas, referencia):
    """Resolve id, nome ou apelido para o registro de casas.json. Casa
    desconhecida devolve None (negada por padrao), igual ao curadoria.js."""
    ref = _normalizar_texto(referencia)
    if not ref:
        return None
    for casa in casas or []:
        nomes = [casa.get("id"), casa.get("nome"), casa.get("nome_completo")]
        nomes += list(casa.get("apelidos") or [])
        if any(n and _normalizar_texto(n) == ref for n in nomes):
            return casa
    return None


def casa_pode_divulgar(casas, referencia, evento=None):
    """Espelho de casaPodeDivulgar do curadoria.js: divulgar sempre;
    divulgar_eletronico so com eletronico=true; selecionar_admin so com
    selecionado_admin/aprovado_admin=true; nao_divulgar e desconhecida nunca."""
    casa = resolver_casa(casas, referencia)
    if not casa:
        return False
    status = casa.get("status")
    if status == "divulgar":
        return True
    if not evento:
        return False
    if status == "divulgar_eletronico":
        return evento.get("eletronico") is True or (
            isinstance(evento.get("tags"), list) and "eletronico" in evento.get("tags"))
    if status == "selecionar_admin":
        return evento.get("selecionado_admin") is True or evento.get("aprovado_admin") is True
    return False


def eventos_da_agenda(eventos, casas, hoje=None):
    """Eventos de hoje em diante (America/Sao_Paulo) que a curadoria deixa
    divulgar, na mesma ordem da agenda do JavaScript: data crescente,
    empate preserva a ordem de eventos.json."""
    hoje = hoje or hoje_sao_paulo()
    lista = []
    for ev in eventos or []:
        if not isinstance(ev, dict):
            continue
        data = str(ev.get("data") or "")
        if not re.match(r"^\d{4}-\d{2}-\d{2}", data):
            continue
        if data[:10] < hoje:
            continue
        if not casa_pode_divulgar(casas, ev.get("casa_id") or ev.get("casa"), ev):
            continue
        lista.append(ev)
    lista.sort(key=lambda ev: str(ev.get("data") or ""))
    return lista


def _hora_limpa(valor):
    texto = str(valor or "").strip()
    m = re.match(r"^(\d{2}):(\d{2})", texto)
    return f"{m.group(1)}:{m.group(2)}" if m else ""


def _dia_semana_pt(data_iso):
    try:
        d = datetime.strptime(str(data_iso)[:10], "%Y-%m-%d")
    except Exception:
        return ""
    return ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
            "sexta-feira", "sábado", "domingo"][d.weekday()]


def _data_hora_com_fuso(data, hora):
    return f"{data}T{hora}:00-03:00"


def _fim_com_fuso(data, inicio, fim):
    """endDate com -03:00. Evento que vira a noite (fim <= inicio, ex.:
    21:00 -> 04:00) termina no dia seguinte."""
    if not fim:
        return ""
    if inicio and fim <= inicio:
        d = datetime.strptime(data, "%Y-%m-%d") + timedelta(days=1)
        return f"{d.strftime('%Y-%m-%d')}T{fim}:00-03:00"
    return f"{data}T{fim}:00-03:00"


OG_IMAGE_PADRAO = "https://cenablumenau.com.br/og.png"

# Valores de schema.org/ItemAvailability aceitos em `disponibilidade` no
# eventos.json. Oferta so sai com preco E disponibilidade confirmados.
DISPONIBILIDADE_VENDA = ("InStock", "LimitedAvailability", "PreOrder",
                         "SoldOut", "Waitlist", "OutOfStock")


def _preco_confirmado(valor):
    """Preco numerico confirmado (>= 0). Vazio, texto ou negativo devolve
    None: sem preco confirmado, o Event nao leva offers (nunca inventa)."""
    if isinstance(valor, bool) or valor is None:
        return None
    texto = str(valor).strip()
    if not texto:
        return None
    try:
        numero = float(texto.replace(",", "."))
    except ValueError:
        return None
    if numero != numero or numero < 0 or numero == float("inf"):
        return None
    return int(numero) if numero.is_integer() else numero


def _url_da_casa(casa):
    """URL oficial ja conhecida no cadastro da casa: site quando existe,
    senao o perfil oficial do Instagram. Sem URL valida, devolve vazio."""
    for campo in ("site", "instagram_url"):
        url = str(casa.get(campo) or "").strip()
        if url.startswith("https://"):
            return url
    return ""


def json_ld_evento(ev, casa):
    """Um schema.org Event a partir de um evento de eventos.json. So usa o
    que existe no dado: description reusa a observacao ja exibida na agenda,
    image e a imagem do evento ou o og:image padrao do site, organizer e a
    casa do evento (com a URL oficial do cadastro) e offers so sai com preco
    e disponibilidade confirmados (BRL, nao inventado). Sem hora de inicio,
    startDate fica so a data. Casa fora de casas.json (casa=None) fica com o
    nome que veio no evento, sem endereco inventado."""
    evento = {"@type": "Event", "name": str(ev.get("titulo") or "").strip()}
    data = str(ev.get("data") or "")[:10]
    inicio = _hora_limpa(ev.get("hora_inicio"))
    fim = _hora_limpa(ev.get("hora_fim"))
    if data:
        evento["startDate"] = (_data_hora_com_fuso(data, inicio) if inicio else data)
        fim_iso = _fim_com_fuso(data, inicio, fim)
        if fim_iso:
            evento["endDate"] = fim_iso

    descricao = str(ev.get("observacao") or "").strip()
    if descricao:
        evento["description"] = descricao

    imagem = str(ev.get("imagem") or "").strip()
    evento["image"] = imagem if imagem.startswith("https://") else OG_IMAGE_PADRAO

    if casa:
        local = {"@type": "Place",
                 "name": str(casa.get("nome") or casa.get("id") or "").strip()}
        if str(casa.get("endereco") or "").strip():
            local["address"] = str(casa.get("endereco")).strip()
        evento["location"] = local
        organizador = {"@type": "Organization",
                       "name": str(casa.get("nome") or casa.get("id") or "").strip()}
        url_casa = _url_da_casa(casa)
        if url_casa:
            organizador["url"] = url_casa
        evento["organizer"] = organizador
    else:
        ref = str(ev.get("casa_id") or ev.get("casa") or "").strip()
        if ref:
            evento["location"] = {"@type": "Place", "name": ref}

    performers = []
    for nome in ev.get("lineup") or []:
        if not isinstance(nome, str):
            continue
        nome = nome.strip()
        # "Lineup a confirmar" e "a revelar" sao lacuna, nao artista confirmado.
        norm = _normalizar_texto(nome)
        if not norm or "confirmar" in norm or "a revelar" in norm:
            continue
        performers.append(nome)
    if performers:
        evento["performer"] = [{"@type": "MusicGroup", "name": nome} for nome in performers]

    preco = _preco_confirmado(ev.get("preco"))
    disponibilidade = str(ev.get("disponibilidade") or "").strip()
    if preco is not None and disponibilidade in DISPONIBILIDADE_VENDA:
        oferta = {"@type": "Offer", "price": preco, "priceCurrency": "BRL",
                  "availability": "https://schema.org/" + disponibilidade}
        ingresso = str(ev.get("ingresso_url") or "").strip()
        if ingresso.startswith("https://"):
            oferta["url"] = ingresso
        evento["offers"] = oferta
    return evento


def gerar_agenda_json_ld(eventos, casas, hoje=None):
    """@graph com um Event por evento futuro permitido. Vazio quando nao ha
    evento futuro: melhor nao gravar script do que gravar lista vazia."""
    lista = eventos_da_agenda(eventos, casas, hoje)
    grafo = [json_ld_evento(ev, resolver_casa(casas, ev.get("casa_id") or ev.get("casa")))
             for ev in lista]
    if not grafo:
        return ""
    return ('<script type="application/ld+json">\n' +
            json.dumps({"@context": "https://schema.org", "@graph": grafo},
                       indent=2, ensure_ascii=False) +
            '\n</script>')


VAZIO_AGENDA_HTML = (
    '<div class="empty"><b>Nada na agenda por aqui</b>'
    'Nenhum evento futuro de casa liberada. Quando a próxima festa for anunciada, '
    'ela entra aqui depois de conferida na fonte.</div>'
)


def contagem_da_agenda(quantos):
    if not quantos:
        return "Nenhum evento por aqui (ainda)."
    return (f"{quantos} evento" + ("" if quantos == 1 else "s") +
            " · só casas com divulgação liberada.")


def gerar_agenda_html(eventos, casas, hoje=None):
    """HTML estatico da agenda, no mesmo formato que o renderAgenda do
    index.html monta no navegador: casa, titulo, data/horario, lineup,
    observacao e links de ingresso/fonte. Sem JavaScript a home ja mostra
    so os eventos futuros; com JavaScript o renderAgenda substitui o
    conteudo (nao duplica) e junta os eventos aprovados do Supabase."""
    lista = eventos_da_agenda(eventos, casas, hoje)
    if not lista:
        return VAZIO_AGENDA_HTML
    e = lambda s: html.escape("" if s is None else str(s), quote=True)
    artigos = []
    for ev in lista:
        data = str(ev.get("data") or "")[:10]
        casa = resolver_casa(casas, ev.get("casa_id") or ev.get("casa"))
        dia = data[8:10]
        try:
            mes = MESES_CURTOS[int(data[5:7]) - 1]
        except Exception:
            mes = ""
        ano = data[0:4]
        inicio = _hora_limpa(ev.get("hora_inicio"))
        fim = _hora_limpa(ev.get("hora_fim"))
        hora = (" · " + e(inicio) + ("–" + e(fim) if fim else "")) if inicio else " · horário a confirmar"
        if casa:
            casa_txt = e(casa.get("nome")) + " — " + e(casa.get("endereco"))
        else:
            casa_txt = e(ev.get("casa_id") or ev.get("casa") or "")
        insta = ""
        if casa and casa.get("instagram_url"):
            insta = (' · <a href="' + e(casa.get("instagram_url")) +
                     '" target="_blank" rel="noopener">@' + e(casa.get("instagram")) + '</a>')
        lineup = ev.get("lineup") or []
        lineup_html = ('<p class="evento-lineup"><b>Lineup</b> ' +
                       ", ".join(e(x) for x in lineup) + '</p>') if lineup else ""
        obs_html = (f'<p class="evento-obs">{e(ev.get("observacao"))}</p>'
                    if ev.get("observacao") else "")
        ingresso = str(ev.get("ingresso_url") or "").strip()
        fonte = str(ev.get("fonte") or "").strip()
        fonte_html = ('<a class="btn" href="' + e(fonte) +
                      '" target="_blank" rel="noopener">Fonte ↗</a>'
                      if fonte and fonte != ingresso else "")
        ingresso_html = ('<a class="btn btn-primary" href="' + e(ingresso) +
                         '" target="_blank" rel="noopener">Ingressos ↗</a>') if ingresso else ""
        artigos.append(
            '<article class="evento">'
            '<div class="evento-data"><b>' + dia + '</b><span>' + mes + ' ' + ano + '</span>'
            '<i>' + e(_dia_semana_pt(data)) + hora + '</i></div>'
            '<div><h3>' + e(ev.get("titulo")) + '</h3>'
            '<p class="evento-casa">' + casa_txt + insta + '</p>' +
            lineup_html + obs_html +
            '<div class="evento-acoes">' + ingresso_html + fonte_html + '</div></div>'
            '</article>'
        )
    return "\n".join(artigos)


def gravar_agenda_estatica(pagina_path=None, eventos_path="eventos.json",
                           casas_path="casas.json", hoje=None):
    """Grava a agenda estatica e o JSON-LD Event no index.html, entre os
    marcadores MARCA_AGENDA / MARCA_AGENDA_JSONLD, e o texto da contagem.
    Devolve a lista de eventos renderizados."""
    pagina_path = pagina_path or PAGINA_HTML
    if not os.path.exists(pagina_path):
        aviso("index.html nao encontrado", "Agenda estatica nao foi atualizada.")
        return []
    try:
        with open(eventos_path, encoding="utf-8") as f:
            eventos = json.load(f)
    except Exception as exc:
        aviso("eventos.json ilegivel", f"Agenda estatica gravada sem eventos: {exc}")
        eventos = []
    try:
        with open(casas_path, encoding="utf-8") as f:
            casas = (json.load(f) or {}).get("casas") or []
    except Exception as exc:
        aviso("casas.json ilegivel", f"Agenda estatica gravada sem casas: {exc}")
        casas = []

    lista = eventos_da_agenda(eventos, casas, hoje)
    conteudo_html = gerar_agenda_html(eventos, casas, hoje)
    conteudo_ld = gerar_agenda_json_ld(eventos, casas, hoje)

    with open(pagina_path, encoding="utf-8") as f:
        pagina = f.read()

    for (abre, fecha), conteudo in (
        (MARCA_AGENDA, conteudo_html),
        (MARCA_AGENDA_JSONLD, conteudo_ld),
    ):
        i, j = pagina.find(abre), pagina.find(fecha)
        if i == -1 or j == -1 or j < i:
            aviso("Marcador ausente no index.html", f"{abre} ... {fecha}")
            continue
        pagina = pagina[:i + len(abre)] + "\n" + conteudo + "\n" + pagina[j:]

    contagem = html.escape(contagem_da_agenda(len(lista)), quote=True)
    pagina = re.sub(
        r'(<span id="agenda-count" role="status">)[^<]*(</span>)',
        lambda m: m.group(1) + contagem + m.group(2),
        pagina, count=1,
    )

    with open(pagina_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(pagina)
    return lista


def popup_home_html():
    """Bloco do pop-up da home: CSS + HTML + JS, visual preto/verde neon.

    Pop-up do EP "We Like Groove", do Wes (BR), na home. Some sozinho a
    partir de 04/01/2027 00:00 -03 e so aparece uma vez por sessao
    (sessionStorage). Sem imagem externa: a arte e CSS puro.
    """
    return '''<style>
  /* ---------- pop-up da home (EP do Wes) — some sozinho em 04/01/2027 ---------- */
  .popup-overlay{position:fixed;inset:0;z-index:200;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.88)}
  .popup-overlay[hidden]{display:none}
  .popup{--neon:#39ff14;--neon-2:#b6ff5c;position:relative;width:100%;max-width:480px;max-height:calc(100vh - 40px);overflow:auto;background:#030703;background-image:repeating-linear-gradient(0deg,rgba(57,255,20,.045) 0 1px,transparent 1px 4px);border:1px solid rgba(57,255,20,.55);border-top:5px solid var(--neon);border-radius:var(--radius);padding:28px 24px 22px;text-align:center;color:#e8ffe0;box-shadow:0 24px 80px rgba(0,0,0,.85),0 0 0 1px rgba(57,255,20,.25),0 0 70px rgba(57,255,20,.22);animation:popup-entra .45s var(--ease)}
  @keyframes popup-entra{from{transform:scale(.88);opacity:0}to{transform:scale(1);opacity:1}}
  .popup-fechar{position:absolute;top:8px;right:10px;width:38px;height:38px;border:1px solid rgba(57,255,20,.5);border-radius:var(--radius);background:#061006;color:var(--neon);font-size:19px;line-height:1;cursor:pointer}
  .popup-fechar:hover{background:var(--neon);color:#000}
  .popup-kicker{margin:0 0 12px;font-family:var(--font-mono);font-size:12px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--neon);text-shadow:0 0 12px rgba(57,255,20,.6)}
  .popup-vinil{width:96px;height:96px;margin:0 auto 12px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle,#000 0 11%,var(--neon) 11% 27%,#071207 27% 31%,#050505 31% 100%),repeating-radial-gradient(circle,#0b0b0b 0 2px,#000 2px 5px);box-shadow:0 0 0 2px rgba(57,255,20,.35),0 0 34px rgba(57,255,20,.35);animation:popup-gira 6s linear infinite}
  .popup-vinil span{font-family:var(--font-mono);font-size:9px;font-weight:700;letter-spacing:.08em;color:#000}
  @keyframes popup-gira{to{transform:rotate(360deg)}}
  .popup h2{margin:0 0 8px;font-size:clamp(32px,8vw,48px);line-height:.98;letter-spacing:-.02em;text-transform:uppercase;color:#fff}
  .popup h2 .neon{display:block;color:var(--neon);text-shadow:0 0 18px rgba(57,255,20,.55)}
  .popup-sub{margin:0 auto 14px;max-width:42ch;color:#a9c9a0;font-size:14px;line-height:1.5}
  .popup-sub b{color:#e8ffe0}
  .popup-faixas{list-style:none;margin:0 0 16px;padding:10px 12px;text-align:left;background:rgba(57,255,20,.05);border:1px solid rgba(57,255,20,.28);border-radius:var(--radius);font-family:var(--font-mono);font-size:14px}
  .popup-faixas li{display:flex;align-items:center;gap:10px;padding:6px 4px;border-bottom:1px dashed rgba(57,255,20,.18)}
  .popup-faixas li:last-child{border-bottom:0}
  .popup-faixas li span{flex:0 0 auto;width:22px;color:var(--neon);font-weight:700}
  .popup-faixas li b{font-weight:400}
  .popup-faixas li.destaque{background:rgba(57,255,20,.12);border-radius:3px;color:#fff}
  .popup-faixas li.destaque b{font-weight:700}
  .popup-faixas li em{margin-left:auto;font-style:normal;font-size:10px;letter-spacing:.08em;text-transform:uppercase;color:var(--neon);white-space:nowrap}
  .popup-cta{display:block;margin:0 auto 10px;padding:14px 20px;background:var(--neon);border:1px solid var(--neon);border-radius:var(--radius);color:#000;font-weight:700;font-size:17px;letter-spacing:.02em;box-shadow:0 0 24px rgba(57,255,20,.4);animation:popup-pulsa 1.8s ease-in-out infinite}
  .popup-cta:hover{background:var(--neon-2)}
  @keyframes popup-pulsa{0%,100%{transform:scale(1)}50%{transform:scale(1.035)}}
  .popup-dispensar{padding:6px 10px;border:0;background:none;color:#7fa377;font-size:13px;cursor:pointer;text-decoration:underline}
  .popup-dispensar:hover{color:#e8ffe0}
  .popup-rodape{margin:14px 0 0;padding-top:12px;border-top:1px solid rgba(57,255,20,.2);color:#6f9468;font-family:var(--font-mono);font-size:11px;line-height:1.6}
  @media (max-width:680px){
    .popup-overlay{padding:12px}
    .popup{padding:24px 16px 18px;max-height:calc(100vh - 24px)}
    .popup-vinil{width:76px;height:76px;margin-bottom:10px}
    .popup-faixas{font-size:13px;padding:8px 10px}
    .popup-faixas li em{font-size:9px}
    .popup-cta{font-size:16px;padding:13px 16px}
  }
  @media (prefers-reduced-motion:reduce){
    .popup,.popup-vinil,.popup-cta{animation:none}
  }
</style>
<!-- Pop-up do EP "We Like Groove", do Wes (BR) — lancado em 28/12/2026 pela
     La Blue Label (LBL284). Aparece 1x por sessao (sessionStorage) e some
     sozinho a partir de 04/01/2027 00:00 -03. -->
<div class="popup-overlay" id="popup-wes" hidden role="dialog" aria-modal="true" aria-labelledby="popup-wes-titulo">
  <div class="popup">
    <button type="button" class="popup-fechar" id="popup-wes-fechar" aria-label="Fechar">✕</button>
    <p class="popup-kicker">LANÇAMENTO NOVO NA CENA</p>
    <div class="popup-vinil" aria-hidden="true"><span>LBL284</span></div>
    <h2 id="popup-wes-titulo">WES — <span class="neon">WE LIKE GROOVE</span></h2>
    <p class="popup-sub">EP novo do <b>Wes (BR)</b> (@wes___music), pela <b>La Blue Label</b>: <b>5 faixas</b> no ar desde 28/12/2026.</p>
    <ol class="popup-faixas" aria-label="Faixas de We Like Groove">
      <li><span>01</span><b>Move like that</b></li>
      <li><span>02</span><b>Nasty</b></li>
      <li><span>03</span><b>Blunt</b></li>
      <li><span>04</span><b>We like groove</b></li>
      <li class="destaque"><span>05</span><b>Castle</b><em>★ favorita da curadoria</em></li>
    </ol>
    <a class="popup-cta" id="popup-wes-cta" href="https://open.spotify.com/album/6AKK569MjIIDkIiZQSyJk4" target="_blank" rel="noopener">▶ Ouvir no Spotify</a>
    <button type="button" class="popup-dispensar" id="popup-wes-dispensar">dispensar</button>
    <p class="popup-rodape">WES — WE LIKE GROOVE • La Blue Label (LBL284) • 28/12/2026 • 5 faixas</p>
  </div>
</div>
<script>
(function () {
  var CHAVE = 'popup-wes-we-like-groove-2026-12-28';
  var FIM = new Date('2027-01-04T00:00:00-03:00'); /* a partir daqui, nunca exibe */
  var overlay = document.getElementById('popup-wes');
  if (!overlay) return;

  function jaViu() {
    try { return sessionStorage.getItem(CHAVE) === '1'; } catch (e) { return false; }
  }
  function marcarVisto() {
    try { sessionStorage.setItem(CHAVE, '1'); } catch (e) { /* modo privado: mostra de novo, sem quebrar nada */ }
  }
  function fechar() { marcarVisto(); overlay.hidden = true; }

  if (Date.now() >= FIM.getTime()) return; /* data-limite passou: some sozinho */
  if (jaViu()) return; /* já apareceu nesta sessão: não enche o saco */

  document.getElementById('popup-wes-fechar').addEventListener('click', fechar);
  document.getElementById('popup-wes-dispensar').addEventListener('click', fechar);
  document.getElementById('popup-wes-cta').addEventListener('click', marcarVisto);
  overlay.addEventListener('click', function (ev) { if (ev.target === overlay) fechar(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && !overlay.hidden) fechar();
  });

  setTimeout(function () {
    overlay.hidden = false;
    var btn = document.getElementById('popup-wes-fechar');
    if (btn && btn.focus) btn.focus();
  }, 600);
})();
</script>'''


def gravar_popup_home(pagina_path=None):
    """Grava o pop-up da home entre os marcadores MARCA_POPUP.

    Chamado a cada coleta, como a agenda: o bloco do pop-up nao se perde
    quando o gerador diario reescreve o index.html. Devolve True se gravou.
    """
    pagina_path = pagina_path or PAGINA_HTML
    if not os.path.exists(pagina_path):
        aviso("index.html nao encontrado", "Popup da home nao foi atualizado.")
        return False
    with open(pagina_path, encoding="utf-8") as f:
        pagina = f.read()
    abre, fecha = MARCA_POPUP
    i, j = pagina.find(abre), pagina.find(fecha)
    if i == -1 or j == -1 or j < i:
        aviso("Marcador ausente no index.html", f"{abre} ... {fecha}")
        return False
    pagina = pagina[:i + len(abre)] + "\n" + popup_home_html() + "\n" + pagina[j:]
    with open(pagina_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(pagina)
    return True


def coletar_lancamentos():
    # Lido antes de qualquer escrita, senao nao ha com o que comparar depois.
    inicio = time.monotonic()
    faixas_antes, artistas_antes = estado_anterior()

    perfis = carregar_perfis()
    if not perfis:
        erro("Nenhum perfil para consultar: o artistas.txt e a planilha falharam os dois. "
             "O vitrine.json atual foi mantido.")
        sys.exit(1)

    vitrine = []
    falhas = []
    for url in perfis:
        try:
            print(f"Buscando: {url}")
            user = client.resolve(url)

            faixas = []
            for track in client.get_user_tracks(user.id, limit=PAGINA_SOUNDCLOUD):
                faixas.append({
                    "artista": user.username,
                    # avatar e perfil vem na MESMA resposta do resolve(), sem
                    # requisicao extra - e o que deixa a vitrine mostrar gente
                    # em vez de so nome de arquivo.
                    "avatar": user.avatar_url or "",
                    "perfil": user.permalink_url or "",
                    "titulo": track.title,
                    "url": track.permalink_url,
                    "capa": track.artwork_url or "",
                    "data": track.created_at.strftime("%Y-%m-%d") if track.created_at else "1970-01-01",
                    # duracao diz na hora se e set de 2h ou faixa de 4min
                    "duracao": track.duration or 0,
                    "genero": (track.genre or "").strip(),
                })
        except Exception as e:
            # Um perfil ruim (link errado no formulario, conta apagada) nao pode
            # derrubar a vitrine dos outros: vira aviso visivel e o fluxo segue.
            falhas.append(url)
            aviso("Perfil ignorado", f"{url} -> {e}")
            continue

        # A API nao devolve as faixas em ordem cronologica, entao ordena antes
        # de cortar - senao as vagas do artista sao preenchidas com faixas
        # aleatorias do perfil em vez das mais recentes.
        faixas.sort(key=lambda f: f["data"], reverse=True)
        if not faixas:
            # Perfil resolveu mas nao devolveu faixa nenhuma: conta renomeada,
            # esvaziada ou privada. Antes passava em silencio e o artista
            # sumia da vitrine sem ninguem saber por que.
            aviso("Perfil sem faixas", f"{url} resolveu, mas nao devolveu nenhuma faixa.")
        if FAIXAS_POR_ARTISTA > 0:
            achadas = len(faixas)
            faixas = faixas[:FAIXAS_POR_ARTISTA]
            print(f"  {user.username}: {achadas} no perfil, {len(faixas)} na vitrine")

        vitrine.extend(faixas)

    # Nunca sobrescreve a vitrine com lista vazia (SoundCloud fora do ar, ou a
    # soundcloud-v2 quebrada porque a API nao oficial mudou). Aqui falha de
    # proposito: o vitrine.json antigo continua no ar e o GitHub manda e-mail.
    if not vitrine:
        erro(f"Nenhuma faixa coletada de {len(perfis)} perfis. A API do SoundCloud pode ter "
             "mudado (soundcloud-v2 desatualizada). O vitrine.json atual foi mantido.")
        sys.exit(1)

    vitrine.sort(key=lambda x: x["data"], reverse=True)

    with open(SAIDA, "w", encoding="utf-8") as f:
        json.dump(vitrine, f, indent=2, ensure_ascii=False)

    por_artista = {}
    for item in vitrine:
        por_artista[item["artista"]] = por_artista.get(item["artista"], 0) + 1

    print(f"{len(vitrine)} faixas de {len(por_artista)} artistas gravadas em {SAIDA}.")
    print(f"Varredura levou {time.monotonic() - inicio:.1f}s.")
    for artista, quantas in sorted(por_artista.items(), key=lambda kv: -kv[1]):
        print(f"  {quantas:>2}x {artista}")

    novas_faixas = [f for f in vitrine if f["url"] not in faixas_antes]
    novos_artistas = {f["artista"] for f in vitrine if f["artista"] not in artistas_antes}

    # Artista novo e a notificacao que o Andre pediu: `::notice` aparece
    # destacado no topo da pagina da execucao, nao enterrado no log.
    for nome in sorted(novos_artistas):
        print(f"::notice title=Entrou artista novo na vitrine::{nome}")
    if novas_faixas and not novos_artistas:
        print(f"::notice title=Lancamentos novos::{len(novas_faixas)} faixas entraram nesta varredura")

    # Pedidos de remocao aguardando aprovacao: so a contagem aparece no
    # status.json e no resumo. Nada e removido sozinho — a aprovacao e
    # manual, pelo Andre, na planilha de remocoes (ver README).
    remocoes = remocoes_pendentes()
    if remocoes:
        aviso("Remocoes pendentes",
              f"{remocoes} pedido(s) de remocao aguardando aprovacao na planilha de remocoes.")

    # Eventos enviados aguardando aprovacao: so a contagem aparece no
    # status.json e no resumo. Nada entra na agenda sozinho — a aprovacao e
    # manual, pelo Andre, na planilha de eventos (ver README).
    eventos = eventos_pendentes()
    if eventos:
        aviso("Eventos pendentes",
              f"{eventos} envio(s) de evento aguardando aprovacao na planilha de eventos.")

    gravar_status(vitrine, por_artista, perfis, falhas, novas_faixas, novos_artistas, remocoes, eventos)
    gravar_historico(vitrine, por_artista, falhas, novas_faixas, novos_artistas)
    injetar_no_html(vitrine)
    gravar_paginas_de_artista(vitrine)
    gravar_indice_de_artistas(vitrine)
    gravar_agenda_estatica()
    gravar_popup_home()
    gravar_arquivos_de_busca(vitrine)
    resumo_do_actions(por_artista, perfis, falhas, novas_faixas, novos_artistas, remocoes, eventos)

    if falhas:
        # ::error aparece destacado no topo da pagina da execucao, nao
        # enterrado no log: e o aviso que a issue #1 pediu quando um perfil
        # nao pode ser lido. Nao falha o job: a vitrine dos outros continua.
        erro(
            f"{len(falhas)} de {len(perfis)} perfis nao entraram: " + ", ".join(falhas)
        )
        aviso(
            f"{len(falhas)} de {len(perfis)} perfis nao entraram",
            "Confira se o link esta certo ou se a conta ainda existe: " + ", ".join(falhas),
        )


if __name__ == "__main__":
    coletar_lancamentos()
