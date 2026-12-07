cmake_minimum_required(VERSION 3.16)
project(VoxelCraftGL VERSION 1.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(OpenGL REQUIRED)
find_package(glfw3 CONFIG REQUIRED)
find_package(glm CONFIG REQUIRED)

# GLAD OpenGL 3.3 Core loader placed in third_party/glad
add_library(glad STATIC third_party/glad/src/glad.c)
target_include_directories(glad PUBLIC third_party/glad/include)

add_executable(voxelcraft
  src/main.cpp
  src/Chunk.cpp
)

if(MSVC)
  target_compile_options(voxelcraft PRIVATE /O2 /W4 /permissive-)
else()
  target_compile_options(voxelcraft PRIVATE -O2 -Wall -Wextra)
endif()

target_include_directories(voxelcraft PRIVATE include)
target_link_libraries(voxelcraft PRIVATE
  glad
  glfw
  glm::glm
  OpenGL::GL
)

# Copy GLSL shaders next to the Windows/Linux executable for offline play
add_custom_command(TARGET voxelcraft POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory
    ${CMAKE_CURRENT_SOURCE_DIR}/shaders
    $<TARGET_FILE_DIR:voxelcraft>/shaders
)
