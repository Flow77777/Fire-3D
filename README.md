# Feras do Eclipse

Jogo de luta 2D local para duas pessoas no mesmo teclado ou contra a CPU, feito do zero em HTML, CSS e JavaScript puro (Canvas 2D). Sem bibliotecas, imagens ou sons externos — personagens, cenário "Templo do Eclipse" e efeitos sonoros são gerados pelo próprio código.

## Como jogar

Abra o `index.html` em qualquer navegador moderno (não precisa de instalação nem servidor), ou sirva a pasta com qualquer servidor estático:

```bash
python3 -m http.server 8000
# depois abra http://localhost:8000
```

## Modos

- **Contra CPU** — dificuldade Fácil, Normal ou Difícil (a IA reage com atraso, sem truques)
- **2 Jogadores** — confronto local no mesmo teclado, melhor de três rounds de 99 segundos
- **Treino** — boneco que não ataca; botões durante a luta fazem ele defender, agachar, pular e restaurar vidas

## Controles padrão (remapeáveis na tela de controles)

| Ação | Jogador 1 | Jogador 2 |
|---|---|---|
| Mover | A / D | ← / → |
| Pular | W | ↑ |
| Agachar | S | ↓ |
| Ataque rápido | F | 1 |
| Ataque forte | G | 2 |
| Defesa (segurar) | H | 3 |
| Especial (50 de energia) | J | 4 |

Pausar: **Esc** ou **P**. Em telas de toque, botões do Jogador 1 aparecem automaticamente.

## Arquivos

- `index.html` — telas (inicial, seleção, controles, créditos, luta)
- `style.css` — visual cinematográfico da interface
- `script.js` — lutadores, física, combate, IA, áudio procedural (Web Audio API)

## 📱 APK Android

O jogo também vira um app Android via **Capacitor** (pasta `android/`, modo paisagem, ícone próprio de eclipse):

- **`FerasDoEclipse.apk`** na raiz do repositório é o instalável pronto — baixe no celular e toque para instalar (o Android pode pedir permissão para instalar apps de fora da Play Store na primeira vez).
- A cada push nesta branch, o GitHub Actions (`.github/workflows/build-apk.yml`) recompila o APK e o publica como artefato `FerasDoEclipse-APK`.
- Para gerar localmente (com Android SDK instalado): `npm install && npm run sync && cd android && ./gradlew assembleDebug` → APK em `android/app/build/outputs/apk/debug/`.

Sem música: apenas efeitos sonoros curtos gerados por código, com controle de volume e opção de reduzir o tremor de tela.
