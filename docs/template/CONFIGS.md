# Configurations

- [FBX exports](#fbx-exports)
- [glTF exports](#gltf-exports)
- [GLB exports](#glb-exports)
- [UVPackmaster3 profiles](#uvpackmaster3-profiles)
- [Substance Painter](#substance-painter)

---

# glTF Exports

Used when exporting models for use in the DCL scene. Export textures into a `tex` folder beside the glTF.

![Blender export gltf settings](gltf_export_settings.png)

---

# GLB Exports

Only where Decentraland requires GLB: wearables for upload to the market, and avatar emotes (`*_emote.glb`). Export every scene model as glTF.

![Blender export glb settings](glb_export_settings.png)

---

# FBX Exports

Only used when exporting to Substance Painter.

![Blender export fbx settings](fbx_export_settings.png)

---

# UVPackMaster3 profiles

Pack UVs in UVPackMaster. The asset pipeline targets more than 75% texel use.

---

# Substance Painter

## Project settings

When creating a new project use the following settings:

> IMPORTANT: DCL requires using **OpenGL** style normals, not DirectX

![Substance project settings](substance_project_settings.png)

## Texture set settings

Use the texture set settings shown here:

![Substance texture set settings](substance_texture_set_settings.png)
