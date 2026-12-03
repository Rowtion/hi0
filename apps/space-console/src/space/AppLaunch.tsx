import type {ReactNode} from 'react';
import {useI18n} from '../i18n';
import {ArcButton} from '../ui/arc';

/** Space owns the launch presentation; the application supplies its real readiness. */
export function AppLaunch({name,logo,ready,error,onRetry,waiting,children}:{
  name:string;logo:ReactNode;ready:boolean;error:boolean;onRetry:()=>void;waiting?:string;children:ReactNode;
}) {
  const {t}=useI18n();
  const revealed=ready&&!error;
  return <div className="app-launch" data-ready={revealed} data-state={error?'failed':revealed?'ready':'loading'} aria-busy={!revealed&&!error}>
    <div className="app-launch__content" inert={!revealed} aria-hidden={!revealed}>{children}</div>
    <div className="app-launch__splash" aria-hidden={revealed}>
      <div className="app-launch__identity">{logo}<span className="app-launch__name">{name}</span></div>
      <div className="app-launch__status" role="status">
        {error?<><p>{t('space.launch.failed')}</p><ArcButton onClick={onRetry}>{t('common.retry')}</ArcButton></>:
          <><span className="app-launch__activity" aria-hidden="true"/><span className="sr-only">{waiting??t('space.launch.opening',{name})}</span>{waiting&&<p>{waiting}</p>}</>}
      </div>
    </div>
  </div>;
}
