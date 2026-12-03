export function reorderDesktopItems<T extends {id:string}>(items:T[],active:string,target:string):T[]{
  const from=items.findIndex(item=>item.id===active),to=items.findIndex(item=>item.id===target);
  if(from<0||to<0||from===to)return items;
  const next=[...items];next.splice(to,0,next.splice(from,1)[0]);return next;
}
export function desktopDropTarget(point:{x:number;y:number},rects:Map<string,{left:number;right:number;top:number;bottom:number}>){
  let nearest:string|null=null,distance=Infinity;
  for(const [id,rect] of rects){
    if(point.x>=rect.left&&point.x<=rect.right&&point.y>=rect.top&&point.y<=rect.bottom)return id;
    const dx=Math.max(rect.left-point.x,0,point.x-rect.right),dy=Math.max(rect.top-point.y,0,point.y-rect.bottom);
    const next=dx*dx+dy*dy;
    if(next<distance){distance=next;nearest=id;}
  }
  return nearest;
}
