import {useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode,type RefObject,type CSSProperties} from 'react';
import {DndContext,DragOverlay,MouseSensor,TouchSensor,KeyboardSensor,useSensor,useSensors,useDraggable,useDroppable,type CollisionDetection,type DragStartEvent,type DragOverEvent,type DragEndEvent} from '@dnd-kit/core';
import {motion,useReducedMotion} from 'motion/react';
import {GripHorizontal} from 'lucide-react';
import {useI18n} from '../i18n';
import {desktopDropTarget,reorderDesktopItems} from './desktop-reorder';

type Item={id:string};
export function useDesktopReorder<T extends Item>({items,pageItems,enabled,viewport,onCommit,onActiveChange}:{items:T[];pageItems:T[];enabled:boolean;viewport:RefObject<HTMLDivElement|null>;onCommit:(items:T[])=>void;onActiveChange:(id:string|null)=>void}){
  const sensors=useSensors(useSensor(MouseSensor,{activationConstraint:{delay:300,tolerance:6}}),useSensor(TouchSensor,{activationConstraint:{delay:350,tolerance:8}}),useSensor(KeyboardSensor));
  const [preview,setPreview]=useState<T[]|null>(null),[node,setNode]=useState<HTMLElement|null>(null);
  const drag=useRef<{id:string;items:T[];rects:Map<string,DOMRect>;scrollTop:number;order:T[]}|null>(null);
  const suppressClick=useRef(false);
  const clickTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const reset=useCallback(()=>{drag.current=null;setPreview(null);setNode(null);onActiveChange(null);if(clickTimer.current)clearTimeout(clickTimer.current);clickTimer.current=setTimeout(()=>{suppressClick.current=false;},180);},[onActiveChange]);
  useEffect(()=>{if(!enabled)reset();},[enabled,reset]);
  useEffect(()=>{const cancel=()=>reset();window.addEventListener('resize',cancel);return()=>window.removeEventListener('resize',cancel);},[reset]);
  useEffect(()=>()=>{if(clickTimer.current)clearTimeout(clickTimer.current);},[]);
  const collisionDetection:CollisionDetection=useCallback(({pointerCoordinates,active})=>{
    const current=drag.current,view=viewport.current;
    if(!current||!view)return [];
    const translated=active.rect.current.translated;
    const point=pointerCoordinates??(translated?{x:translated.left+translated.width/2,y:translated.top+translated.height/2}:null);
    if(!point)return [];
    const bounds=view.getBoundingClientRect();
    if(point.x<bounds.left||point.x>bounds.right||point.y<bounds.top||point.y>bounds.bottom)return [];
    const id=desktopDropTarget({x:point.x,y:point.y+view.scrollTop-current.scrollTop},current.rects);
    return id?[{id}]:[];
  },[viewport]);
  function onDragStart({active}:DragStartEvent){
    if(!enabled)return;
    const tiles=[...viewport.current?.querySelectorAll<HTMLElement>('.desktop-tile[data-capability]')??[]];
    const source=tiles.find(tile=>tile.dataset.capability===active.id);
    if(!source)return;
    const ids=new Set(pageItems.map(item=>item.id));
    drag.current={id:String(active.id),items:[...items],order:items,scrollTop:viewport.current?.scrollTop??0,rects:new Map(tiles.filter(tile=>ids.has(tile.dataset.capability!)).map(tile=>[tile.dataset.capability!,tile.getBoundingClientRect()]))};
    suppressClick.current=true;onActiveChange(String(active.id));setPreview(items);setNode(source);
  }
  function onDragOver({over}:DragOverEvent){
    const current=drag.current;if(!current||!over)return;
    const next=reorderDesktopItems(current.items,current.id,String(over.id));
    if(next.map(item=>item.id).join(',')===current.order.map(item=>item.id).join(','))return;
    current.order=next;setPreview(next);
  }
  function onDragEnd({over}:DragEndEvent){
    const current=drag.current;
    const next=current&&over?reorderDesktopItems(current.items,current.id,String(over.id)):null;
    reset();
    if(enabled&&current&&next&&next.some((item,index)=>item.id!==current.items[index]?.id))onCommit(next);
  }
  return {items:preview??items,node,suppressClick,context:{sensors,collisionDetection,onDragStart,onDragOver,onDragEnd,onDragCancel:reset}};
}

export function ReorderTile({id,label,disabled,children,style,...props}:{id:string;label:string;disabled:boolean;children:ReactNode;style:CSSProperties;[key:string]:unknown}){
  const {t}=useI18n();
  const drag=useDraggable({id,disabled}),drop=useDroppable({id,disabled});
  const reduce=useReducedMotion();
  function blocked(target:EventTarget|null){return target instanceof Element&&Boolean(target.closest('.music-widget__controls,input,select,textarea,a,[data-no-drag]'));}
  return <motion.article {...props} ref={node=>{drag.setNodeRef(node);drop.setNodeRef(node);}} layout="position" transition={{layout:{duration:reduce?0:.22,ease:[.22,1,.36,1]}}} style={style} data-dragging={drag.isDragging} aria-describedby={drag.attributes['aria-describedby']}
    onMouseDown={event=>{if(!blocked(event.target))drag.listeners?.onMouseDown?.(event);}}
    onTouchStart={event=>{if(!blocked(event.target))drag.listeners?.onTouchStart?.(event);}}>
    {children}
    {!disabled?<button ref={drag.setActivatorNodeRef} {...drag.attributes} onKeyDown={event=>drag.listeners?.onKeyDown?.(event)} className="desktop-reorder-handle" data-no-drag aria-label={t('space.reorder.moveAria',{label})}><GripHorizontal size={16}/></button>:null}
  </motion.article>;
}
function DragPreview({node}:{node:HTMLElement}){
  const root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const clone=node.cloneNode(true) as HTMLElement;
    clone.removeAttribute('id');clone.removeAttribute('data-dragging');clone.removeAttribute('aria-describedby');
    clone.querySelectorAll('[id]').forEach(element=>element.removeAttribute('id'));
    clone.inert=true;clone.style.width='100%';clone.style.height='100%';clone.style.transform='none';
    root.current?.replaceChildren(clone);
    return()=>clone.remove();
  },[node]);
  return <div ref={root} className="desktop-drag-preview" aria-hidden="true"/>;
}
export function DesktopDragLayer({children,node,context}:{children:ReactNode;node:HTMLElement|null;context:ReturnType<typeof useDesktopReorder>['context']}){
  const {t}=useI18n();
  const reduce=useReducedMotion();
  return <DndContext {...context} accessibility={{screenReaderInstructions:{draggable:t('space.reorder.instructions')},announcements:{onDragStart:()=> t('space.reorder.pickedUp'),onDragOver:()=> t('space.reorder.moved'),onDragEnd:({over})=>over?t('space.reorder.dropped'):t('space.reorder.cancelled'),onDragCancel:()=> t('space.reorder.cancelled')}}}>
    {children}<DragOverlay zIndex={80} dropAnimation={reduce?null:{duration:180,easing:'cubic-bezier(.22,1,.36,1)'}}>{node?<DragPreview node={node}/>:null}</DragOverlay>
  </DndContext>;
}
