# Roadmap até a sala de aula — Classroom RPG

Escrito em 2026-12-14, a partir da crítica do dono: o primeiro episódio
("The Bell of Bellingham") foi removido porque a história era desconectada,
as escolhas não importavam e só matar avançava. Este roadmap é a ordem
sincera para o jogo ser usado de verdade numa turma — não uma lista de
desejos. Cada fase tem critério de pronto verificável; não pular fase.

## Fase 1 — Pessoas, não salas (FEITA nesta rodada, v2.4)

- Episódio antigo removido do conteúdo jogável.
- NPCs nomeados com personalidade e objetivo (`content/npcs.json`):
  Marta, Tomas, Lina e Bram, na vila de Emberford.
- Diálogo como cena de primeira classe: fala do NPC e opções em inglês na
  tela dos jogadores; personalidade/objetivo/memória só no console do GM.
- Rota pacífica sempre visível e suficiente para resolver o encontro sem
  combate; rota violenta existe, começa combate e é lembrada.
- Julgamento do professor (Weak/Good/Great) move a disposição do NPC,
  além de mover o dado.
- Memória persistente entre sessões (chave própria no localStorage):
  o mesmo NPC lembra da turma, cumprimenta pelo que fizeram e muda de
  disposição. Apagar save não apaga relações; "Forget NPC memory" apaga.
- Arco curto conectado substituindo o removido: "The River Remembers"
  (6 cenas, cada escolha alimenta a próxima via flags/disposição).

**Critério de pronto:** testes de NPC/memória/rotas verdes; suíte Node
verde; stress 120/120; publicado e servido conferido.

## Fase 2 — Playtest real (o gargalo de verdade)

Nada nesta fase é código novo. Uma sessão com turma real, projetor real,
50 minutos reais.

- Rodar "The River Remembers" com uma turma; anotar onde a turma trava,
  onde ri, onde o professor precisa improvisar fora do roteiro.
- Medir: quantos alunos falaram inglês em voz alta; tempo por cena;
  se a rota pacífica foi escolhida alguma vez sem o professor empurrar.
- Testar as duas janelas físicas (projetor + console) e o áudio na sala.

**Critério de pronto:** sessão feita e anotações escritas; lista de
fricções reais (não imaginadas) vira a Fase 3. Se a turma não falar,
nenhuma feature salva — redesenhar o prompt, não adicionar conteúdo.

## Fase 3 — Consequências que atravessam episódios

- Segundo e terceiro arcos na mesma região, reutilizando os mesmos NPCs:
  quem ajudou Marta é recebido diferente; quem atacou Tomas paga por isso
  em diálogo, não só em HP.
- Finais múltiplos por disposição acumulada, não por uma rolagem.
- NPCs que procuram a turma (um NPC aparece porque lembra de vocês).
- Exportar/importar a memória do mundo em arquivo (trocar de computador
  da escola sem perder as relações da turma).

**Critério de pronto:** jogar o arco 2 depois do arco 1 muda texto e
opções de forma visível para a turma; export/import testado.

## Fase 4 — Escola sem internet e sem fricção

- Offline de verdade (service worker): abrir uma vez com internet e
  funcionar depois sem rede, como o Verb Lab.
- Recuperação de save corrompido com mensagem clara, sem tela branca.
- Guia de 1 página para o professor: montar em 2 minutos, teclas, o que
  fazer se a sincronização cair.

**Critério de pronto:** modo avião depois da primeira abertura joga uma
sessão inteira; professor novo monta sem ajuda.

## Fase 5 — Arte e identidade

- Sprites reais dos 4 NPCs e das classes pelo manifesto já existente, ou
  assumir o pixel desenhado por código como identidade e caprichar nele.
- Retratos de NPC no diálogo (a fala ganha rosto).
- Som revisado na sala: audível no fundo, sem irritar na frente.

**Critério de pronto:** screenshot da tela dos jogadores não parece
protótipo para quem vê de fora.

## Fase 6 — Licença e distribuição

- Licença "grátis para usar, mas meu", igual à do Verb Lab: uso pessoal
  e em sala gratuito; comercial/republicação só com autorização.
- README com foto/gif da tela dos jogadores e do console, instruções de
  playtest e changelog sincronizado.

**Critério de pronto:** outro professor consegue abrir, entender e jogar
sem falar com o autor; direitos reservados por escrito.

## Fora do roadmap (de propósito)

- Conta, servidor, monitoramento de alunos, loja de aplicativo: custo e
  complexidade que não servem à sala.
- Campanhas/cartuchos genéricos antes de 3 arcos bons na mesma vila:
  profundidade com as mesmas pessoas vale mais que largura vazia.
- Expedição Aleatória continua como modo de revisão rápida, mas não é o
  coração: o coração é conversar com gente que lembra de você.
