import {forwardRef,useEffect,useRef,type ComponentPropsWithoutRef} from 'react';

/** Approved day cloud / night sky material; forwards Radix trigger props and ref. */
export const HiCommandButton=forwardRef<HTMLButtonElement,ComponentPropsWithoutRef<'button'>>(function HiCommandButton(props,ref){
 const shake=useRef<Animation|null>(null);
 useEffect(()=>()=>{shake.current?.cancel();},[]);
 return <button {...props} ref={ref} className={`chat-composer__hi ${props.className??''}`} onClick={event=>{
  props.onClick?.(event);
  const panel=event.currentTarget.closest<HTMLElement>('.space-chat-page');
  shake.current?.cancel();
  if(!panel||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  // Animate translate separately so dragging and the panel's entry transform stay intact.
  shake.current=panel.animate([
   {translate:'0px 0px'},{translate:'-4px 0px'},{translate:'4px 0px'},
   {translate:'-3px 0px'},{translate:'2px 0px'},{translate:'0px 0px'},
  ],{duration:300,easing:'ease-in-out'});
 }}>
  <svg className="hi-capsule__material" viewBox="0 0 64 34" aria-hidden="true" focusable="false"><g className="hi-capsule__stars" fill="#d7eaff">
    <circle cx="8" cy="24" r=".7" opacity=".95"/>
    <circle cx="13" cy="13" r=".45" opacity=".65"/>
    <circle cx="18" cy="7" r=".65" opacity=".9"/>
    <circle cx="24" cy="4" r=".4" opacity=".6"/>
    <circle cx="39" cy="5" r=".5" opacity=".75"/>
    <circle cx="47" cy="8" r=".75" opacity="1"/>
    <circle cx="54" cy="12" r=".45" opacity=".7"/>
    <circle cx="59" cy="19" r=".65" opacity=".95"/>
    <circle cx="51" cy="24" r=".4" opacity=".6"/>
    <circle cx="45" cy="29" r=".7" opacity=".9"/>
    <circle cx="36" cy="30" r=".4" opacity=".65"/>
    <circle cx="25" cy="29" r=".55" opacity=".8"/>
    <circle cx="17" cy="26" r=".4" opacity=".65"/>
    <circle cx="5" cy="17" r=".45" opacity=".7"/>
    <path d="M10 5.5Q10.3 8.2 12.5 8.5Q10.3 8.8 10 11.5Q9.7 8.8 7.5 8.5Q9.7 8.2 10 5.5Z"/>
    <path d="M55 24Q55.2 26 57 26.2Q55.2 26.4 55 28.4Q54.8 26.4 53 26.2Q54.8 26 55 24Z"/>
   </g></svg>
  <span className="hi-cloud-colours" aria-hidden="true"><i/><i/><i/><i/></span>
  <span className="hi-cloud-glass" aria-hidden="true"/>
  <span className="hi-css-waves" aria-hidden="true"><span/><span/><span/></span>
  <svg xmlns="http://www.w3.org/2000/svg" className="hi-capsule__label" viewBox="65 -30 950 830" aria-hidden="true" focusable="false">
 <g transform="translate(0 760) scale(1 -1)" fill="currentColor" stroke="currentColor" strokeWidth="54" strokeLinejoin="round">
  <path d="M142 -5Q123 -5 110.0 8.0Q97 21 97 40V657Q97 676 110.0 689.5Q123 703 142 703Q161 703 174.5 689.5Q188 676 188 657V463Q188 391 260 391H495Q567 391 567 463V657Q567 676 580.0 689.5Q593 703 612 703Q631 703 644.5 689.5Q658 676 658 657V40Q658 21 644.5 8.0Q631 -5 612 -5Q593 -5 580.0 8.0Q567 21 567 40V234Q567 306 495 306H260Q188 306 188 234V40Q188 21 174.5 8.0Q161 -5 142 -5Z" stroke="currentColor" strokeWidth="54" strokeLinejoin="round"/>
  <g transform="translate(800 0)"><path d="M124 -5Q105 -5 92.0 8.0Q79 21 79 40V469Q79 489 92.0 502.0Q105 515 124 515Q144 515 157.0 502.0Q170 489 170 469V40Q170 21 157.0 8.0Q144 -5 124 -5Z"/><path transform="translate(0 36)" d="M122 614Q101 614 86.0 629.0Q71 644 71 665V669Q71 690 86.0 705.0Q101 720 122 720H128Q149 720 164.0 705.0Q179 690 179 669V665Q179 644 164.0 629.0Q149 614 128 614Z"/></g>
 </g>
</svg>
  <svg className="hi-capsule__spark" viewBox="0 0 8 10" aria-hidden="true" focusable="false"><path d="M4 0C4.4 3.8 4.7 4.4 8 5C4.7 5.6 4.4 6.2 4 10C3.6 6.2 3.3 5.6 0 5C3.3 4.4 3.6 3.8 4 0Z"/></svg>
  <svg className="hi-capsule__spark hi-capsule__secondary-spark" viewBox="0 0 8 10" aria-hidden="true" focusable="false"><path d="M4 0C4.4 3.8 4.7 4.4 8 5C4.7 5.6 4.4 6.2 4 10C3.6 6.2 3.3 5.6 0 5C3.3 4.4 3.6 3.8 4 0Z"/></svg>
 </button>;
});
