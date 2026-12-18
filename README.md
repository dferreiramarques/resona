# RESONA — Ambient Resynthesis

App web (PWA) que transforma o som da sala em música ambiente: ouve o microfone e usa-o para modular uma camada sintetizada, com filtros e reverberação. Também aceita um ficheiro .wav como fonte.

## Usar

Abre o `resona.html` num browser recente (HTTPS ou localhost) e carrega em **ligar**. O microfone predefinido abre automaticamente. O `index.html` é a página de produto.

- **Constelação**: cada nó é uma luz; arrastar à volta dele funciona como pad XY sobre dois parâmetros (↔ X, ↕ Y). Dá para mexer em vários nós ao mesmo tempo com vários dedos.
- **A distância é tempo**: arrastar o centro de um nó muda-o de sítio, e isso altera o som. A distância vida↔A/B é o ritmo de cada engine (os impulsos de luz que viajam da vida até ao engine são as notas); entrada↔sala é quanto essa entrada é ouvida; grão↔sala é a memória dos grãos; espaço↔saída é o pré-delay da reverb; voz↔sala é a articulação do vocoder; a posição horizontal de A/B é o pan.
- **Deriva**: o nó fica onde o puseres e o canto do ecrã mais próximo define o carácter de todo o synth: superior esquerdo PCM (bitcrush), superior direito FM, inferior esquerdo grão, inferior direito ruído digital; ao centro o som fica limpo. No círculo dele, a direção do ponto é a direção da deriva e a distância ao centro é a velocidade: uma luz-fantasma sai do nó até à borda do ecrã nessa direção e volta, e o som segue-a. Com o ponto ao centro, não há deriva.
- **Várias entradas**: **+ entrada** lista os microfones e interfaces USB ligados; cada entrada é um nó âmbar (X = pan, Y = ganho). Também aceita ficheiros de áudio em loop. Duplo toque no centro de uma entrada (ou o botão no ⚙) liga/desliga-a sem perder a posição nem os valores.
- **Projeção**: **P** (ou ⛶) esconde a interface e põe a constelação em ecrã inteiro. **R** faz a constelação rodar devagar (também no projetor); outra vez **R** abranda até parar, e **Shift+R** volta devagar à posição original. **projetor** abre uma segunda janela, sincronizada em tempo real, para arrastar para o ecrã do projetor.
- **⚙**: escala, tónica, vozes, engines A/B e modo de saída (colunas com anti-eco, ou auscultadores/PA isolado).
- **Arpejo** (no ⚙): ligado/desligado (tecla **A**), densidade (o mesmo que o ↕ do nó vida) e volume. A densidade reage à sala: em silêncio quase não toca, quando alguém toca abre. As teclas por grau da escala contam a partir da fundamental do acorde que está a soar (1-3-5 = tríade), por isso o arpejo acompanha as mudanças de acorde; escolhe também 1–3 oitavas e o padrão: *brisa* (o predefinido: passos vizinhos, mais espaçados, notas que crescem sem ataque), sobe, desce, sobe e desce ou aleatório.
- **Acordes** (no ⚙): *vaguear* é o comportamento de sempre (o acorde muda sozinho, puxado pelo que o mic ouve); *fixo na tónica* segura o acorde nos graus marcados (só I = uma nota que nunca muda; I + III + V = tríade), e o arpejo toca esses mesmos graus.
- **Tempo** (no ⚙): *livre* ou 40–240 BPM. Com tempo, A e B pulsam numa grelha comum de semicolcheias (a distância vida↔A/B diz quantas esperam), o eco segue o tempo e, a vaguear, o acorde muda a cada 1/2/4/8/16 compassos, sempre na barra.
- **Ganho de entrada** (no ⚙): −12 a +30 dB em todas as entradas, antes de tudo o resto (útil para mics USB fracos).
- **Pergunta e resposta** (no ⚙): liga o modo e escolhe o que vais tocar (voz/instrumento agudo, baixo ou teclado MIDI). **AltGr** começa a ouvir a frase; **AltGr** outra vez para, e o Resona responde com os procedimentos de Joseph Schillinger (inversão, retrógrado, retrógrado invertido, intervalos multiplicados, rotação, ritmo de interferência), na escala e tónica do Resona, sempre a acabar na tónica. Com tempo ligado, a resposta entra na barra seguinte. *Respostas seguidas* faz a resposta virar a pergunta seguinte (2, 4 ou 8 vezes). Por omissão a resposta sai no próprio som do Resona (uma voz de pad que desliza de nota em nota e passa pelo carácter, coro, eco e reverb) e em modo *brisa*: contorno mais estreito, mais lenta e sem ataques marcados. Também há *como foi tocado* e as vozes corda, sopro e gotas. **Amostra:** segura **Ctrl** e toca uma nota; ao largar, o Resona guarda esse som (com a altura detetada) e a resposta passa a tocar as notas com ele, afinado nota a nota e com o meio em loop nas notas longas. A amostra fica guardada no browser para a próxima vez; apaga-se no ⚙. O AltGr não dispara a amostra, e Ctrl com outra tecla (atalhos) cancela-a. Um pedal que envie AltGr (um ESP32 como teclado Bluetooth, com a tecla Alt direita) ou CC64 por MIDI faz o mesmo que a tecla.
- **Snapshots** (no ⚙): oito memórias do som inteiro (parâmetros e posição dos nós). Toca num número para recuperar, **guardar…** e depois um número para guardar; no teclado **1–8** recupera e **Shift+1–8** guarda.

O áudio é processado no próprio browser: nada é gravado nem enviado para servidores.

## Online

O site é estático e corre em qualquer alojamento com HTTPS (o microfone exige HTTPS).

**Railway**: em railway.app → *New Project* → *Deploy from GitHub repo* → escolhe `resona`. O Railway usa o `Dockerfile` (Caddy a servir os ficheiros) e volta a publicar a cada push para `main`. Em *Settings → Networking → Generate Domain* obténs o endereço público.

A partir desse endereço, o Chrome/Edge oferece **Instalar app**: fica numa janela própria e funciona offline.

## Versão offline num só ficheiro

No ⚙ → **usar sem internet** → **descarregar versão offline** (ou o link na página de produto), o browser junta o `resona.html`, os scripts e as fontes num único `resona-offline.html`. Abre com duplo clique no Chrome ou no Edge, sem internet, sem servidor e sem instalar nada; o microfone funciona a partir do ficheiro. As definições e a amostra ficam guardadas por browser, à parte das do site. O mesmo sítio mostra **instalar app** quando o browser deixa instalar o Resona como app.

## Programa para instalar (Windows, macOS, Linux)

A versão desktop é uma app Electron que carrega os ficheiros por um protocolo interno (`resona://`): não abre servidor nem localhost.

- **Usar a partir do código**: `npm install` e depois `npm run desktop`.
- **Gerar o instalador localmente**: `npm run dist:win` (ou `dist:mac` num Mac, `dist:linux`). O instalador fica em `dist/`.
- **Sempre em dia, sozinho**: cada push para `main` que mude a app (o `resona.html`, os scripts, o `desktop/` ou o `package.json`) faz o workflow `desktop` subir a versão (v1.0.6 → v1.0.7), construir os instaladores dos três sistemas e o `resona-offline.html`, e publicá-los num *release* novo. Mudanças só na página de produto ou no README não geram release. Também dá para forçar uma versão com uma tag (`git tag v2.0.0 && git push origin v2.0.0`) ou correr o workflow à mão no separador Actions.
- **Ficheiro offline a partir do código**: `npm run offline` gera o `resona-offline.html` (o mesmo que o botão do ⚙ descarrega).
- **Atualizações**: na app desktop, ⚙ → *versão* → **procurar atualização**. Nunca atualiza sozinha; no Windows e no Linux descarrega e instala ao reiniciar, no macOS abre a página de download.

Os instaladores não estão assinados: no Windows aparece o aviso do SmartScreen (*Mais informações → Executar mesmo assim*); no macOS abre-se com clique direito → *Abrir*.

## Privacy

Nothing you create is sent to a server: your data stays in your browser. Privacy policy: <https://dferreiramarques.github.io/resona/privacy.html>

## Licença

MIT — ver [LICENSE](LICENSE).

Feito por David Marques · [monco.io](https://monco.io) · [Ko-fi](https://ko-fi.com/dferreiramarques)
