export function moveBy<T extends {id:string}>(items:T[], id:string, direction:number):T[] {
  const from=items.findIndex(item=>item.id===id), to=from+direction;
  if(from<0||to<0||to>=items.length)return items;
  const result=[...items]; [result[from],result[to]]=[result[to],result[from]];return result;
}
