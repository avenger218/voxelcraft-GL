@echo off
setlocal enabledelayedexpansion

echo === VoxelCraft GL — Windows Offline Build ===

where cmake >nul 2>&1
if errorlevel 1 (
  echo [ERROR] CMake not found in PATH. Install CMake 3.16+ and try again.
  exit /b 1
)

if defined VCPKG_ROOT (
  set "TOOLCHAIN=-DCMAKE_TOOLCHAIN_FILE=%VCPKG_ROOT%\scripts\buildsystems\vcpkg.cmake"
  echo Using vcpkg toolchain: %VCPKG_ROOT%
) else (
  set "TOOLCHAIN="
  echo VCPKG_ROOT not set; relying on system CMake package paths for glfw3 and glm.
)

if not exist "third_party\glad\src\glad.c" (
  echo [NOTE] Place GLAD OpenGL 3.3 Core loader files in third_party\glad\ before compiling.
)

cmake -B build-win -DCMAKE_BUILD_TYPE=Release %TOOLCHAIN%
if errorlevel 1 exit /b 1

cmake --build build-win --config Release --parallel
if errorlevel 1 exit /b 1

echo.
echo Build complete! Run build-win\Release\voxelcraft.exe (or build-win\voxelcraft.exe) for offline play.
endlocal
