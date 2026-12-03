type Box={left:number;right:number;top:number;bottom:number};
type Direction='ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown';

/** Follow rendered positions, including responsive packing and mixed tile sizes. */
export function spatialNeighbor(boxes:Box[],index:number,direction:Direction):number {
  const current=boxes[index];if(!current)return index;
  const horizontal=direction==='ArrowLeft'||direction==='ArrowRight';
  const forward=direction==='ArrowRight'||direction==='ArrowDown';
  const axis=(box:Box)=>horizontal?[box.left,box.right]:[box.top,box.bottom];
  const cross=(box:Box)=>horizontal?[box.top,box.bottom]:[box.left,box.right];
  const [start,end]=axis(current),[near,far]=cross(current);
  const center=(start+end)/2,crossCenter=(near+far)/2;
  const candidates=boxes.flatMap((box,i)=>{
    if(i===index)return [];
    const [a,b]=axis(box),[c,d]=cross(box);
    if(forward?(a+b)/2<=center:(a+b)/2>=center)return [];
    // A card on the same row cannot become a Down target merely because it is taller.
    if(forward?a<end-1:b>start+1)return [];
    const gap=Math.max(0,forward?a-end:start-b);
    const crossGap=Math.max(0,near-d,c-far);
    return [{index:i,lane:crossGap===0?0:1,distance:Math.hypot(gap,crossGap),offset:Math.abs((c+d)/2-crossCenter)}];
  });
  candidates.sort((a,b)=>a.lane-b.lane||a.distance-b.distance||a.offset-b.offset||a.index-b.index);
  return candidates[0]?.index??index;
}
