export function reorderDesktopItems<T extends {id:string}>(items:T[],active:string,target:string):T[]{
  const from=items.findIndex(item=>item.id===active),to=items.findIndex(item=>item.id===target);
  if(from<0||to<0||from===to)return items;
  const next=[...items];next.splice(to,0,next.splice(from,1)[0]);return next;
}
