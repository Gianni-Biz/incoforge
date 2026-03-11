/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import { Upload, Download, FileCode, CheckCircle2, AlertCircle, RefreshCw, Layers, PlusSquare, FileStack } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Types ---

interface IconSize {
  size: number;
  enabled: boolean;
}

interface IconLayer {
  size: number;
  blob: Blob;
}

// --- Constants ---

const DEFAULT_SIZES: IconSize[] = [
  { size: 16, enabled: true },
  { size: 32, enabled: true },
  { size: 48, enabled: true },
  { size: 64, enabled: true },
  { size: 128, enabled: true },
  { size: 256, enabled: true },
];

// --- Helper: ICO Parsing & Encoding ---

const parseICO = async (buffer: ArrayBuffer): Promise<IconLayer[]> => {
  const view = new DataView(buffer);
  const count = view.getUint16(4, true);
  const layers: IconLayer[] = [];

  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16;
    const width = view.getUint8(offset + 0) || 256;
    const height = view.getUint8(offset + 1) || 256;
    const size = view.getUint32(offset + 8, true);
    const dataOffset = view.getUint32(offset + 12, true);
    
    const blob = new Blob([buffer.slice(dataOffset, dataOffset + size)], { type: 'image/png' });
    layers.push({ size: width, blob });
  }

  return layers;
};

const encodeICO = async (layers: IconLayer[]): Promise<Blob> => {
  const header = new ArrayBuffer(6);
  const headerView = new DataView(header);
  headerView.setUint16(0, 0, true);
  headerView.setUint16(2, 1, true);
  headerView.setUint16(4, layers.length, true);

  const directorySize = layers.length * 16;
  const directory = new ArrayBuffer(directorySize);
  const directoryView = new DataView(directory);

  const imageDataParts: Uint8Array[] = [];
  let currentOffset = 6 + directorySize;

  for (let i = 0; i < layers.length; i++) {
    const { size, blob } = layers[i];
    const arrayBuffer = await blob.arrayBuffer();
    const uint8Array = new Uint8Array(arrayBuffer);
    
    directoryView.setUint8(i * 16 + 0, size >= 256 ? 0 : size);
    directoryView.setUint8(i * 16 + 1, size >= 256 ? 0 : size);
    directoryView.setUint8(i * 16 + 2, 0);
    directoryView.setUint8(i * 16 + 3, 0);
    directoryView.setUint16(i * 16 + 4, 1, true);
    directoryView.setUint16(i * 16 + 6, 32, true);
    directoryView.setUint32(i * 16 + 8, uint8Array.length, true);
    directoryView.setUint32(i * 16 + 12, currentOffset, true);

    imageDataParts.push(uint8Array);
    currentOffset += uint8Array.length;
  }

  return new Blob([header, directory, ...imageDataParts], { type: 'image/x-icon' });
};

// --- Main Component ---

export default function App() {
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [baseIcoBuffer, setBaseIcoBuffer] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState<string>('icon');
  const [isProcessing, setIsProcessing] = useState(false);
  const [sizes, setSizes] = useState<IconSize[]>(DEFAULT_SIZES);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [mode, setMode] = useState<'create' | 'append'>('create');
  
  const svgInputRef = useRef<HTMLInputElement>(null);
  const icoInputRef = useRef<HTMLInputElement>(null);

  const handleSvgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'image/svg+xml') {
      setError('Please upload a valid SVG file.');
      return;
    }
    setFileName(file.name.replace('.svg', ''));
    setError(null);
    setSuccess(false);
    const reader = new FileReader();
    reader.onload = (event) => setSvgContent(event.target?.result as string);
    reader.readAsText(file);
  };

  const handleIcoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(false);
    const reader = new FileReader();
    reader.onload = (event) => setBaseIcoBuffer(event.target?.result as ArrayBuffer);
    reader.readAsArrayBuffer(file);
  };

  const toggleSize = (size: number) => {
    setSizes(prev => prev.map(s => s.size === size ? { ...s, enabled: !s.enabled } : s));
  };

  const generateICO = async () => {
    if (!svgContent) return;
    setIsProcessing(true);
    setError(null);

    try {
      let finalLayers: IconLayer[] = [];

      if (mode === 'append') {
        if (!baseIcoBuffer) throw new Error('Please upload a base ICO file to append to.');
        const existingLayers = await parseICO(baseIcoBuffer);
        // Remove any existing 128x128 layer to avoid duplicates if that's the goal, 
        // or just append. User said "append only the 128x128".
        finalLayers = [...existingLayers];
        const newLayerBlob = await svgToPngBlob(svgContent, 128);
        finalLayers.push({ size: 128, blob: newLayerBlob });
      } else {
        const enabledSizes = sizes.filter(s => s.enabled);
        if (enabledSizes.length === 0) throw new Error('Please select at least one size.');
        for (const { size } of enabledSizes) {
          const blob = await svgToPngBlob(svgContent, size);
          finalLayers.push({ size, blob });
        }
      }

      const icoBlob = await encodeICO(finalLayers);
      const url = URL.createObjectURL(icoBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${fileName}_updated.ico`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred during conversion.');
    } finally {
      setIsProcessing(false);
    }
  };

  const svgToPngBlob = (svg: string, size: number): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Could not get canvas context'));
      const img = new Image();
      const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      img.onload = () => {
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          if (blob) resolve(blob);
          else reject(new Error('Canvas toBlob failed'));
        }, 'image/png');
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Failed to load SVG into image'));
      };
      img.src = url;
    });
  };

  return (
    <div className="min-h-screen bg-[#E4E3E0] text-[#141414] font-sans selection:bg-[#141414] selection:text-[#E4E3E0]">
      <header className="border-b border-[#141414] p-6 flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tighter uppercase flex items-center gap-2">
            <Layers className="w-6 h-6" />
            IconForge
          </h1>
          <p className="text-xs opacity-50 uppercase tracking-widest mt-1">SVG to Multi-Format ICO</p>
        </div>
        <div className="flex gap-4">
          <button 
            onClick={() => setMode('create')}
            className={`px-4 py-2 text-[10px] uppercase font-bold border border-[#141414] transition-all ${mode === 'create' ? 'bg-[#141414] text-white' : 'bg-transparent hover:bg-white'}`}
          >
            New ICO
          </button>
          <button 
            onClick={() => setMode('append')}
            className={`px-4 py-2 text-[10px] uppercase font-bold border border-[#141414] transition-all ${mode === 'append' ? 'bg-[#141414] text-white' : 'bg-transparent hover:bg-white'}`}
          >
            Append Layer
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8">
        <div className="lg:col-span-7 space-y-8">
          <section className="bg-white border border-[#141414] p-8 shadow-[4px_4px_0px_0px_rgba(20,20,20,1)]">
            <h2 className="font-serif italic text-xl mb-6 flex items-center gap-2">
              <PlusSquare className="w-5 h-5" />
              01. Source SVG
            </h2>
            <div 
              onClick={() => svgInputRef.current?.click()}
              className={`border-2 border-dashed border-[#141414] p-12 text-center cursor-pointer transition-colors hover:bg-neutral-50 group ${svgContent ? 'bg-neutral-50' : ''}`}
            >
              <input type="file" ref={svgInputRef} onChange={handleSvgUpload} accept=".svg" className="hidden" />
              <div className="flex flex-col items-center gap-4">
                {svgContent ? <FileCode className="w-12 h-12 text-emerald-600" /> : <Upload className="w-12 h-12 opacity-20" />}
                <div>
                  <p className="font-bold uppercase tracking-tight">{svgContent ? fileName + '.svg' : 'Drop SVG file here'}</p>
                  <p className="text-xs opacity-50 mt-1">This will be converted to 128x128px</p>
                </div>
              </div>
            </div>
          </section>

          {mode === 'append' && (
            <section className="bg-white border border-[#141414] p-8 shadow-[4px_4px_0px_0px_rgba(20,20,20,1)]">
              <h2 className="font-serif italic text-xl mb-6 flex items-center gap-2">
                <FileStack className="w-5 h-5" />
                02. Base ICO File
              </h2>
              <div 
                onClick={() => icoInputRef.current?.click()}
                className={`border-2 border-dashed border-[#141414] p-12 text-center cursor-pointer transition-colors hover:bg-neutral-50 group ${baseIcoBuffer ? 'bg-neutral-50' : ''}`}
              >
                <input type="file" ref={icoInputRef} onChange={handleIcoUpload} accept=".ico" className="hidden" />
                <div className="flex flex-col items-center gap-4">
                  {baseIcoBuffer ? <Layers className="w-12 h-12 text-blue-600" /> : <Upload className="w-12 h-12 opacity-20" />}
                  <div>
                    <p className="font-bold uppercase tracking-tight">{baseIcoBuffer ? 'Existing ICO Loaded' : 'Drop existing .ICO here'}</p>
                    <p className="text-xs opacity-50 mt-1">We will append the 128x128 layer to this file</p>
                  </div>
                </div>
              </div>
            </section>
          )}

          {mode === 'create' && (
            <section className="bg-white border border-[#141414] p-8 shadow-[4px_4px_0px_0px_rgba(20,20,20,1)]">
              <h2 className="font-serif italic text-xl mb-6">02. Output Formats</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {sizes.map(({ size, enabled }) => (
                  <button
                    key={size}
                    onClick={() => toggleSize(size)}
                    className={`p-4 border border-[#141414] text-left transition-all flex flex-col gap-2 ${enabled ? 'bg-[#141414] text-white' : 'bg-white text-[#141414] hover:bg-neutral-100'}`}
                  >
                    <span className="text-xs font-mono opacity-50">{size}x{size}</span>
                    <span className="font-bold uppercase tracking-tighter">{size === 128 ? 'Windows Standard' : 'Icon Layer'}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="lg:col-span-5 space-y-8">
          <section className="bg-white border border-[#141414] p-8 shadow-[4px_4px_0px_0px_rgba(20,20,20,1)] sticky top-8">
            <h2 className="font-serif italic text-xl mb-6">03. Forge & Merge</h2>
            <div className="aspect-square bg-[#F5F5F3] border border-[#141414] mb-8 flex items-center justify-center relative overflow-hidden">
              {svgContent ? (
                <div className="w-full h-full p-12 flex items-center justify-center" dangerouslySetInnerHTML={{ __html: svgContent }} />
              ) : (
                <div className="text-center opacity-20">
                  <RefreshCw className="w-12 h-12 mx-auto mb-2 animate-spin-slow" />
                  <p className="text-[10px] uppercase tracking-widest">Waiting for input</p>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <button
                disabled={!svgContent || (mode === 'append' && !baseIcoBuffer) || isProcessing}
                onClick={generateICO}
                className={`w-full py-4 border border-[#141414] font-bold uppercase tracking-widest flex items-center justify-center gap-3 transition-all ${
                  !svgContent || (mode === 'append' && !baseIcoBuffer) || isProcessing
                    ? 'opacity-30 cursor-not-allowed'
                    : 'bg-[#141414] text-white hover:translate-x-[-2px] hover:translate-y-[-2px] hover:shadow-[4px_4px_0px_0px_rgba(0,0,0,0.2)]'
                }`}
              >
                {isProcessing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Download className="w-5 h-5" />}
                {mode === 'append' ? 'Append & Export' : 'Generate .ICO'}
              </button>

              <AnimatePresence mode="wait">
                {error && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-3">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {error}
                  </motion.div>
                )}
                {success && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-3">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    Merge successful! Layer added to ICO.
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
