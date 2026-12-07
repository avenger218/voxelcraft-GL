# Building VoxelCraft GL for Offline Windows Play (C++17 / OpenGL 3.3 Core)

## Prerequisites (Windows 10 / 11)
1. **Visual Studio 2022** (Desktop development with C++) or **MinGW-w64**
2. **CMake 3.16+** (`winget install Kitware.CMake`)
3. **vcpkg** (`glfw3` and `glm`):
   ```bat
   vcpkg install glfw3:x64-windows glm:x64-windows
   set VCPKG_ROOT=C:\vcpkg
   ```
4. **GLAD (OpenGL 3.3 Core, C/C++)**:
   - Generate OpenGL 3.3 Core loader at https://glad.dav1d.de/
   - Extract into `third_party/glad/` (`include/glad/glad.h`, `include/KHR/khrplatform.h`, `src/glad.c`).

## One-Click Build
Run:
```bat
build_windows.bat
```

## Controls in Native Windows Build
- `WASD` — Move
- `Mouse` — Look
- `Left Click` / `Right Click` — Break / Place block
- `Space` — Jump (Survival) / Ascend (Creative Fly)
- `Left Shift` — Descend (Creative Fly)
- `M` — Toggle Survival / Creative Mode
- `F` — Toggle Flight (Creative Mode)
- `Esc` — Quit
