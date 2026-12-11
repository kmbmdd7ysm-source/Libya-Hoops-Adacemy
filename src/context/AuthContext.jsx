import { selectTrackingScope } from '../services/orderVerification';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { prepareCheckoutSignIn } from '../services/checkoutSession';
import { customerRequest } from '../services/customer';

const C = createContext(null);
const sessionUser = user => user ? {
  id:user.id, email:user.email, confirmed_at:user.emailVerifiedAt, email_confirmed_at:user.emailVerifiedAt,
  user_metadata:user.profile || {}, app_metadata:{ provider:'center-vision' },
} : null;
let callback;
async function bootstrap() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('account_action');
  if (!token) return customerRequest('session');
  if (!callback || callback.token !== token) {
    callback = { token, promise:customerRequest('redeem',{ body:{token} }).then(result => {
      const url = new URL(window.location.href);
      url.hash = '';
      if (result.requiresPassword) url.searchParams.set('mode','reset-password');
      else {
        if (result.user && url.searchParams.get('returnTo') === '/checkout') prepareCheckoutSignIn();
        url.searchParams.set('verified','1');
      }
      window.location.replace(url.pathname + url.search);
      return result;
    }).finally(()=>{ callback = null; }) };
  }
  return callback.promise;
}
export function AuthProvider({ children }) {
  const [user,setUser] = useState(null);
  const [loading,setLoading] = useState(true);
  const [recovering,setRecovering] = useState(false);
  const sessionRevision = useRef(0);
  useLayoutEffect(() => {
    if (!loading) selectTrackingScope(user?.id);
  }, [loading, user?.id]);
  const refresh = useCallback(async () => {
    const revision = ++sessionRevision.current;
    const data = await customerRequest('session');
    if (sessionRevision.current === revision) {
      setUser(sessionUser(data.user));
      setRecovering(Boolean(data.requiresPassword));
    }
    return data;
  },[]);
  useEffect(() => {
    let active = true;
    const revision = ++sessionRevision.current;
    bootstrap().then(data => {
      if (active && revision === sessionRevision.current) { setUser(sessionUser(data.user)); setRecovering(Boolean(data.requiresPassword)); }
    }).catch(()=>{ if(active && revision === sessionRevision.current)setUser(null); }).finally(()=>{ if(active)setLoading(false); });
    const sync = () => { if(document.visibilityState==='visible') refresh().catch(()=>{}); };
    document.addEventListener('visibilitychange',sync);
    return () => { active=false; document.removeEventListener('visibilitychange',sync); };
  },[refresh]);
  const api = useMemo(() => {
    const perform = async (action, body, expectedUser) => {
      try {
        const result = await customerRequest(action,{body,userId:expectedUser});
        let next = null;
        if (result.user) { ++sessionRevision.current; next=sessionUser(result.user); setUser(next); setRecovering(false); }
        if (action==='logout' || action==='logout-all' || action==='delete-account') { ++sessionRevision.current; setUser(null); setRecovering(false); }
        return { data:{ ...result, session:next ? {user:next} : null }, error:null };
      } catch (error) { return {data:null,error}; }
    };
    return { user, session:user ? {user} : null, loading, configured:true, cloudConfigured:true, recovering,
      refresh, signIn:(email,password)=>perform('login',{email,password}),
      signUp:(email,password,metadata,returnTo)=>perform('register',{email,password,name:metadata?.display_name || metadata?.fullName,returnTo}),
      resendVerification:(email,returnTo)=>perform('resend',{email,returnTo}), reset:email=>perform('recover',{email}),
      updatePassword:password=>perform(recovering?'redeem':'password',{password},user?.id),
      updateEmail:email=>perform('change-email',{email},user?.id),
      updateMetadata:async metadata=>{
        try {
          const { fullName, full_name, ...fields }=metadata;
          if(!fields.display_name && (fullName||full_name)) fields.display_name=fullName||full_name;
          const profile=await customerRequest('profile',{body:fields,userId:user?.id});
          setUser(current=>current && current.id === user?.id ? {...current,user_metadata:profile} : current);
          return { data:{user},error:null };
        } catch(error) {return {data:null,error};}
      },
      signOut:scope=>perform(scope==='global'?'logout-all':'logout',{}),
      deleteAccount:async()=>{ const r=await perform('delete-account',{},user?.id); if(r.error)throw r.error; },
    };
  },[user,loading,recovering,refresh]);
  return <C.Provider value={api}>{children}</C.Provider>;
}
export const useAuth = () => useContext(C);
