export function sameOriginRequest(input:RequestInfo|URL,init:RequestInit,fetcher=fetch):Promise<Response> {
  return fetcher(input,{...init,mode:"same-origin",referrerPolicy:"same-origin",redirect:"error"});
}
