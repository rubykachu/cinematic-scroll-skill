# cinematic-scroll

An agent skill that teaches how to build immersive, scroll- and camera-driven websites: smooth fast and
slow scroll that rewinds exactly, scrubbed 3D camera moves and scene cuts, click, long-press, mouse-move and
hover reactions, with imagery, video, sound effects and music (three.js + Lenis + GSAP + WebAudio).

```
skills/cinematic-scroll/   the skill: SKILL.md + references/ (loaded on demand)
examples/lantern-tide/    a working five-scene demo built with the skill
.claude-plugin/           plugin manifest
```

## Install (Claude Code)

As a plugin, from this repo:

```
/plugin marketplace add rubykachu/cinematic-scroll-skill
/plugin install cinematic-scroll@cinematic-scroll-skill
```

or just copy the skill folder:

```bash
git clone https://github.com/rubykachu/cinematic-scroll-skill.git
cp -R cinematic-scroll-skill/skills/cinematic-scroll ~/.claude/skills/        # all projects
# or: cp -R ... <your-project>/.claude/skills/                              # one project
```

Other agents that read `SKILL.md` folders work the same way: put `skills/cinematic-scroll` in their skills directory.

## Use

Ask in plain words, for example:

- "Build a scrollytelling landing page with a click-to-enter audio gate and a hold-to-ignite effect."
- "Port this section to a scroll-scrubbed three.js camera move that plays exactly in reverse."

The skill triggers on its own; `SKILL.md` sets the one rule (every state is a function of scroll progress) and
points to the reference for each step. For a full implementation to copy from, see the example below.

## Example: Lantern Tide

```bash
cd examples/lantern-tide
npm ci && npm run dev        # http://localhost:5173  (Node 20+)
```

Click "Begin" (audio and scroll unlock on that click), scroll, move the pointer, hover the buttons, and press and
hold in the lantern-field scene to ignite the lanterns. Details and layout: `examples/lantern-tide/README.md`.

## Licence

Code and documentation: MIT (`LICENSE`). Demo sounds and images: see `examples/lantern-tide/public/CREDITS.md`.
The skill describes techniques observed on public sites; it contains none of their code or assets.
