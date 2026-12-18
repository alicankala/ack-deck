import test from "node:test";
import assert from "node:assert/strict";
import { setupModules } from "./helpers.mjs";

const pages = [[]];
class Pdf {
  internal = {pageSize: {getHeight: () => 110}};
  setFont() {}
  setFontSize() {}
  splitTextToSize(value) { return value.split("\n"); }
  addPage() { pages.push([]); }
  text(line) { pages.at(-1).push(line); }
  output(type) { assert.equal(type, "blob"); return pages; }
}
const { convertTextData } = setupModules([], {dependencies:{mammoth:{},jspdf:{jsPDF:Pdf}}}).load("components/fileConverterEngine");

test("Dönüştürücü satır kaybetmeden PDF sayfasını değiştirir",()=>{
  const out=convertTextData("Bir\nİki\nÜç","md2pdf");
  assert.deepEqual(out.pdfBlob,[["Bir","İki"],["Üç"]]);
});
test("Belge metni HTML olarak çalıştırılmaz",()=>{
  const {textResult}=convertTextData("<script>0</script>&","md2html");
  assert.ok(!textResult.includes("<script>"));
  assert.ok(textResult.includes("&lt;script>0&lt;/script>&amp;"));
});
test("Dönüştürücü tırnaklı virgülü tek alanda tutar",()=>{
  const {textResult}=convertTextData('ad,şehir\nAli,"Karabük, Merkez"',"csv2json");
  assert.deepEqual(JSON.parse(textResult),[{ad:"Ali",şehir:"Karabük, Merkez"}]);
});
