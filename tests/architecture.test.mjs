import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync} from 'node:fs';

const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('Tauri komut kaydı, derleme listesi ve ana pencere izinleri eşleşir',()=>{
  const handler=read('src-tauri/src/lib.rs').split('generate_handler![')[1].split(']')[0];
  const expected=[...handler.matchAll(/::(\w+)/g)].map(m=>m[1]).sort();
  assert.ok(expected.length>20);
  for(const [path,marker] of [['build.rs','commands(&['],['permissions/desktop.toml','commands.allow = [']]){
    const list=read('src-tauri/'+path).split(marker)[1].split(']')[0];
    assert.deepEqual([...list.matchAll(/"(\w+)"/g)].map(m=>m[1]).sort(),expected,path);
  }
});

test('Ortak ve mobil kod masaüstü kaynaklarına bağlanmaz',()=>{
  for(const root of ['shared','mobile/src']){
    for(const name of readdirSync(new URL('../'+root+'/',import.meta.url),{recursive:true})){
      if(!/\.tsx?$/.test(name)) continue;
      const file=root+'/'+name;
      assert.doesNotMatch(read(file),/(?:from\s*|import\s*\(?\s*)["'](?:\.\.\/)+src\//,file);
    }
  }
});

test('Özellik haritasındaki giriş noktaları mevcut',()=>{
  const rows=read('PROJECT_MAP.md').split(/\r?\n/).filter(line=>line.startsWith('|')).slice(2);
  assert.ok(rows.length>0);
  for(const row of rows){
    const cells=row.split('|').map(cell=>cell.trim());
    for(const [i,root] of ['shared','src','mobile/src','cloud/src'].entries()){
      const cell=cells[i+2];
      if(cell==='—') continue;
      for(const name of cell.split(', ')){
        const path='../'+root+'/'+name;
        assert.ok(['.ts','.tsx','.json'].some(ext=>existsSync(new URL(path+(name.endsWith('.json')?'':ext),import.meta.url))),path);
      }
    }
  }
});

test('trashCapture yaprak modülü hiçbir alan store dosyasını import etmez',()=>{
  const src=read('src/trashCapture.ts');
  const forbidden=[
    'taskStore',
    'notesStore',
    'archiveStore',
    'workHubStore',
    'subscriptionStore',
    'mediaStore',
    'studyProgramStore',
    'projectStore',
    'trashRestore',
  ];
  for(const mod of forbidden){
    assert.doesNotMatch(src,new RegExp(`from\\s+["']\\./${mod}["']`),mod);
  }
});
