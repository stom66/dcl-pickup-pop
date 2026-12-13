# Decentraland SDK7 Auth Server Template

A project template for building Decentraland SDK7 scenes with an authoritative server.
It provides separate client, server, and shared code; synchronized ECS components;
server and player persistence helpers; messaging; leaderboards; and optional metrics.

This repository is a starting point, not a finished stock scene. Replace the example
gameplay, model, UI, configuration, and project metadata when creating a project from it.

---

## Contents

- [Resources](#resources)
- [Repository overview](#repository-overview)
- [Getting started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Using this template](#using-this-template)
  - [Previewing the scene](#previewing-the-scene)

## Resources

- [Project structure and extension points](docs/template/PROJECT_STRUCTURE.md)
- [Using the template](docs/template/USING_THE_TEMPLATE.md)
- [Notes for AI agents](AGENTS.md)
- [DCL scene limits calculator](https://docs.google.com/spreadsheets/d/1p4aEoGuguFRqeSSXUCC4DLK-HQ8f1cHM2VzXApo7MBk/edit?usp=sharing)
- [Asset pipeline](docs/template/ASSETS.md)
- [Automatic deployment via GitHub Actions](docs/template/GITHUB_AUTOMATIC_DEPLOYMENT.md)
- [Updating DCL dependencies](docs/template/UPDATE_DCL_DEPENDENCIES.md)
- [Development dependencies](docs/template/DEPENDENCIES.md)
- [Export settings](docs/template/CONFIGS.md)

## Repository overview

The repository root is the Decentraland scene. Creator Hub imports this folder.
A ⊘ marks a folder that stays in git and is excluded from deploy by `.dclignore`, including everything inside it.

- `src/` ⊘ - runtime source
  - `client/` - rendering, input, client messaging, and UI
  - `server/` - authoritative game logic, persistence, and metrics
  - `shared/` - synchronized components, storage helpers, contracts, and utilities
- `assets/` - scene files and authoring sources
  - `scene/` - Creator Hub composite
  - `gltf/` - deployed glTF, with each model's exported textures in `tex/`
  - `audio/` - deployed audio
    - `src/` ⊘ - Audacity and Reaper projects
  - `fonts/` - deployed fonts
  - `images/` - deployed images, including `scene-thumbnail.png`
    - `src/` ⊘ - image sources, eg Affinity files
  - `blends/` ⊘ - Blender files
  - `fbx/` ⊘ - interchange models for Substance
  - `spp/` ⊘ - Substance 3D Painter projects
  - `tex/` ⊘ - source texture library. Maps that ship with a model are exported beside that glTF
- `docs/` ⊘ - project and workflow documentation
  - `TODO_HUMANS.md` - work a person does
  - `TODO_AGENTS.md` - work for an agent
  - `template/` - documentation that ships with the template
    - `PROJECT_STRUCTURE.md` - architecture, runtime boundaries, and extension points
    - `USING_THE_TEMPLATE.md` - setup checklist for a new project
    - `ASSETS.md` - asset pipeline
    - `GITHUB_AUTOMATIC_DEPLOYMENT.md` - deployment automation
    - `UPDATE_DCL_DEPENDENCIES.md` - dependency update workflow
- `reference/` ⊘ - previs for this project. Keep a checkout of another scene outside this repository. The build loads every `main.composite` it finds, so a second scene inside this folder collides with `assets/scene/main.composite`
- `scripts/` ⊘ - development and asset-processing utilities
  - `bash/` - texture, audio, and glTF processing scripts
  - `blender/` - Blender scene, material, bounds, and export helpers

For more detail about how client, server, and shared code fit together, read
[Project structure and extension points](docs/template/PROJECT_STRUCTURE.md).

## Getting started

### Prerequisites

- Install the [Decentraland Creator Hub](https://decentraland.org/download/creator-hub/)
  to import, run, and manage the scene.
- Install the [Decentraland Client](https://decentraland.org/download/) to join and test
  the running scene.
- Install Node.js and npm to run scene commands directly.
- Optional asset utility scripts require Bash. They are primarily tested under Ubuntu
  on WSL; see [Development dependencies](docs/template/DEPENDENCIES.md).

### Using this template

This repository is intended to be copied and customized for a real project. Follow
[Using the template](docs/template/USING_THE_TEMPLATE.md) for the repository setup and project
configuration checklist.

The example model is replaceable. Game state, the scoreboard, player activity,
leaderboards, and metrics are the intended starting skeleton — extend them rather
than deleting them first.

### Previewing the scene

#### First-time Creator Hub setup

1. Launch the Decentraland Creator Hub.
2. Select **Scenes**.
3. Select **Import Scene**.
4. Select this repository folder.

#### Normal Creator Hub use

1. Launch the Decentraland Creator Hub.
2. Select the imported scene.
3. Choose **Preview**.
4. Join the local preview with the Decentraland Client.

Alternatively, run the scene from a terminal:

```sh
npm install
npm run start
```

The auth-server SDK dependencies are intentionally pinned. Read
[the dependency notes](DEVNOTES.md#auth-server) before changing them or accepting an
automatic dependency update.

## License

This work is licensed under the Creative Commons
Attribution-NonCommercial-NoDerivatives 4.0 International License. See the included
license or <http://creativecommons.org/licenses/by-nc-nd/4.0/>.
