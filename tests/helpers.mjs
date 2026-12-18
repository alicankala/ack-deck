import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import ts from 'typescript';
import {posix} from 'node:path';
export function setupModules(initial = [], options = {}) {
  const values = new Map(initial), modules = {}, calls = [];
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => { if (options.failWrite?.(key, value)) throw new Error('quota'); values.set(key, value); }, removeItem: key => values.delete(key) };
  const invoke = async (command, args) => { calls.push({ command, args }); if (options.invoke) return options.invoke(command, args); return { cpuPercent: 18, ramUsedBytes: 8, ramTotalBytes: 16 }; };
  const isTauri = () => Boolean(options.tauri);
  const listen = options.listen ?? (async () => () => {});
  function load(rawName) {
    if (rawName.endsWith('.json')) {
      if (modules[rawName]) return modules[rawName];
      const parsed = JSON.parse(readFileSync(new URL('../src/' + rawName, import.meta.url), 'utf8'));
      modules[rawName] = { default: parsed, ...parsed };
      return modules[rawName];
    }
    const name = rawName.replace(/\.ts$/, '');
    if (modules[name]) return modules[name]; const exports = {}; modules[name] = exports;
    const source = ts.transpileModule(readFileSync(new URL('../src/' + name + '.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    runInNewContext(source, { exports, require: id => options.dependencies && Object.hasOwn(options.dependencies, id) ? options.dependencies[id] : id === 'adhan' ? options.adhan ?? (options.requireAdhan ? options.requireAdhan() : null) : id === 'react' ? (options.react ?? { useState: v => [typeof v === 'function' ? v() : v, () => {}], useEffect: () => {} }) : id === '@tauri-apps/api/core' ? { invoke, isTauri } : id === '@tauri-apps/api/event' ? { listen } : id === '@tauri-apps/plugin-dialog' ? {} : load(posix.normalize(posix.join(posix.dirname(name),id))), crypto: webcrypto, URL, TextEncoder, structuredClone, ...(options.indexedDB ? { indexedDB: options.indexedDB } : {}), window: { localStorage: storage, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: event => options.events?.push(event) }, Event, CustomEvent, Date, setTimeout, clearTimeout, setInterval, clearInterval });
    return exports;
  }
  return { values, calls, storage, load };
}
