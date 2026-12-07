import { useState } from 'react';
import { Check, Copy, Download, FileCode2, Package, X } from 'lucide-react';

import cmakeTxt from '../../cpp/CMakeLists.txt?raw';
import buildBat from '../../cpp/build_windows.bat?raw';
import readmeWin from '../../cpp/README_WINDOWS.md?raw';
import blockHpp from '../../cpp/include/voxel/Block.hpp?raw';
import chunkHpp from '../../cpp/include/voxel/Chunk.hpp?raw';
import raycastHpp from '../../cpp/include/voxel/Raycast.hpp?raw';
import chunkCpp from '../../cpp/src/Chunk.cpp?raw';
import mainCpp from '../../cpp/src/main.cpp?raw';
import voxelVert from '../../cpp/shaders/voxel.vert?raw';
import voxelFrag from '../../cpp/shaders/voxel.frag?raw';

interface SourceFile {
  path: string;
  label: string;
  content: string;
}

const SOURCE_FILES: SourceFile[] = [
  { path: 'cpp/build_windows.bat', label: 'build_windows.bat', content: buildBat },
  { path: 'cpp/README_WINDOWS.md', label: 'README_WINDOWS.md', content: readmeWin },
  { path: 'cpp/CMakeLists.txt', label: 'CMakeLists.txt', content: cmakeTxt },
  { path: 'cpp/src/main.cpp', label: 'src/main.cpp', content: mainCpp },
  { path: 'cpp/src/Chunk.cpp', label: 'src/Chunk.cpp', content: chunkCpp },
  { path: 'cpp/include/voxel/Chunk.hpp', label: 'include/voxel/Chunk.hpp', content: chunkHpp },
  { path: 'cpp/include/voxel/Block.hpp', label: 'include/voxel/Block.hpp', content: blockHpp },
  { path: 'cpp/include/voxel/Raycast.hpp', label: 'include/voxel/Raycast.hpp', content: raycastHpp },
  { path: 'cpp/shaders/voxel.vert', label: 'shaders/voxel.vert', content: voxelVert },
  { path: 'cpp/shaders/voxel.frag', label: 'shaders/voxel.frag', content: voxelFrag },
];

// Minimal pure-TypeScript ZIP writer (Store mode) for one-click Windows C++ project export
function buildZipBlob(files: { name: string; data: Uint8Array }[]): Blob {
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  const crc32 = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centralDir: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const crc = crc32(f.data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // store
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    parts.push(local, f.data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centralDir.push(cd);

    offset += local.length + f.data.length;
  }

  let cdSize = 0;
  for (const cd of centralDir) cdSize += cd.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...(parts as BlobPart[]), ...(centralDir as BlobPart[]), eocd as BlobPart], {
    type: 'application/zip',
  });
}

interface CppSourceModalProps {
  open: boolean;
  onClose: () => void;
}

export function CppSourceModal({ open, onClose }: CppSourceModalProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const activeFile = SOURCE_FILES[selectedIdx];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.label.split('/').pop() ?? 'source.cpp';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadWindowsZip = () => {
    const enc = new TextEncoder();
    const zipBlob = buildZipBlob(
      SOURCE_FILES.map((f) => ({
        name: f.path.replace(/^cpp\//, 'voxelcraft-windows-cpp/'),
        data: enc.encode(f.content),
      })),
    );
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'voxelcraft-windows-cpp.zip';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 md:p-8"
      role="dialog"
      aria-modal="true"
      aria-label="C++17 and OpenGL 3.3 Source Code"
    >
      <div className="flex flex-col w-full max-w-5xl h-[82vh] bg-zinc-900 border border-white/10 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-zinc-950/60 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <FileCode2 className="w-5 h-5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-100 truncate">
                Native C++17 &amp; OpenGL 3.3 Core Codebase (Windows Offline Build)
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                Includes build_windows.bat, CMakeLists.txt, Survival/Creative modes, and GLSL 330 shaders
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleDownloadWindowsZip}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5" />
              <span>Download Windows C++ (.zip)</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-zinc-100 hover:bg-white/10 rounded-lg transition-colors"
              aria-label="Close source viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          <aside className="w-full md:w-60 shrink-0 border-b md:border-b-0 md:border-r border-white/10 bg-zinc-950/40 p-2.5 overflow-x-auto md:overflow-y-auto flex md:flex-col gap-1">
            {SOURCE_FILES.map((file, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={file.path}
                  onClick={() => setSelectedIdx(idx)}
                  className={`text-left px-3 py-2 rounded-lg text-xs font-mono whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5 border border-transparent'
                  }`}
                >
                  {file.label}
                </button>
              );
            })}
          </aside>

          <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-zinc-950">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-zinc-900/50">
              <span className="text-xs font-mono text-zinc-300 truncate">{activeFile.path}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={handleDownloadSingle}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-200 bg-white/5 hover:bg-white/10 border border-white/10 rounded-md transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            </div>

            <pre className="flex-1 p-4 overflow-auto code-scroll text-xs leading-relaxed font-mono text-zinc-200">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
