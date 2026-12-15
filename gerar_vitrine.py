import csv
import html
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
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


def url_artista(nome):
    """URL da pagina de perfil do artista (query param, como a pagina le)."""
    return SITE_URL + "artista.html?artista=" + quote(nome, safe="")


def gerar_json_ld(vitrine):
    """@graph com um MusicGroup por artista e um MusicRecording por faixa.

    So usa o que existe no vitrine.json: nome, perfil e avatar do SoundCloud,
    titulo, url, data e genero da faixa. Nada de bio, genero ou data inventada.
    """
    por_artista = {}
    for item in sorted(vitrine, key=lambda x: x["data"], reverse=True):
        por_artista.setdefault(item["artista"], []).append(item)

    grafo = []
    for nome, faixas in sorted(por_artista.items(), key=lambda kv: kv[0].lower()):
        representante = faixas[0]
        grupo = {
            "@type": "MusicGroup",
            "name": nome,
            "url": url_artista(nome),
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

    roster = []
    for item in _por_artista_ordenado(vitrine):
        nome, perfil, avatar = e(item["artista"]), e(item["perfil"]), e(item["avatar"])
        inicial = e(item["artista"][:1].upper())
        # Link interno pra pagina do artista (e o que o buscador segue); o
        # perfil do SoundCloud fica em data-soundcloud, usado pelo clique com
        # ctrl/cmd. Alt descritivo no avatar, que antes era vazio.
        foto = (f'<img class="avatar" src="{avatar}" alt="Foto de {nome}" loading="lazy" decoding="async">'
                if avatar else f'<span class="avatar avatar-vazio">{inicial}</span>')
        roster.append(
            f'<li><a class="roster-item" href="{e(url_artista(item["artista"]))}" '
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


def gravar_arquivos_de_busca(vitrine=None):
    """robots.txt e sitemap.xml. Higiene basica: sozinhos nao rendem nada,
    servem so para o buscador nao ter desculpa de nao achar a pagina.

    O sitemap lista tambem uma URL por artista (artista.html?artista=...),
    com lastmod da faixa mais recente dele: e o unico jeito de o buscador
    conhecer os perfis, ja que nao ha uma pagina estatica por artista.
    A pagina de saude fica de fora de proposito: e diagnostico, nao conteudo.
    """
    hoje = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    with open("robots.txt", "w", encoding="utf-8", newline="\n") as f:
        f.write("User-agent: *\nAllow: /\n\nSitemap: " + SITE_URL + "sitemap.xml\n")

    urls = [
        (SITE_URL, hoje, "daily"),
        (SITE_URL + "artista.html", hoje, "weekly"),
        (SITE_URL + "entrar.html", hoje, "monthly"),
        # Mapa da cena: paginas estaticas de conteudo que dura (casas,
        # coletivos e circuitos). Entram na lista fixa senao a coleta
        # diaria reescreveria o sitemap sem elas.
        (SITE_URL + "casas.html", hoje, "monthly"),
        (SITE_URL + "coletivos.html", hoje, "monthly"),
        (SITE_URL + "circuitos.html", hoje, "monthly"),
    ]
    if vitrine:
        ultimas = {}
        for item in vitrine:
            nome = item["artista"]
            data = item.get("data") or ""
            if data and data != "1970-01-01" and data > ultimas.get(nome, ""):
                ultimas[nome] = data
        for nome in sorted(ultimas, key=lambda n: n.lower()):
            urls.append((url_artista(nome), ultimas[nome], "weekly"))

    with open("sitemap.xml", "w", encoding="utf-8", newline="\n") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n'
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n')
        for loc, lastmod, freq in urls:
            f.write(f"  <url>\n    <loc>{html.escape(loc)}</loc>\n"
                    f"    <lastmod>{lastmod}</lastmod>\n"
                    f"    <changefreq>{freq}</changefreq>\n  </url>\n")
        f.write("</urlset>\n")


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
