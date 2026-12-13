import type {Message} from "./types";

// Keep the archive append-only. Parent links describe display lineage, never authorization.
export function versionIndex(messages:Message[]){
  const users=new Map<string,Message>(), owners=new Map<string,Message>();
  const parents=new Map<string,string|undefined>(), roots=new Map<string,string>();
  const families=new Map<string,Message[]>(), ends=new Map<string,string>();
  let last:Message|undefined;
  for(const m of messages){
    if(m.role==="user"){
      const revision=m.revisionOf && users.has(m.revisionOf)?m.revisionOf:undefined;
      const root=revision?roots.get(revision)!:m.id;
      parents.set(m.id,revision?parents.get(revision):m.continuesFrom && users.has(m.continuesFrom)?m.continuesFrom:last?.id);
      roots.set(m.id,root);
      const family=families.get(root)??[];
      family.push(m);
      families.set(root,family);
      users.set(m.id,m);
      last=m;
    }else{
      const owner=m.replyTo?users.get(m.replyTo):m.context?.startsWith("原问题 · ")
        ?Array.from(users.values()).reverse().find(q=>m.context!.startsWith("原问题 · "+q.text+" · ")):last;
      if(owner)owners.set(m.id,owner);
    }
  }
  for(const id of [...users.keys()].reverse()){
    const parent=parents.get(id);
    if(!ends.has(id))ends.set(id,id);
    if(parent&&!ends.has(parent))ends.set(parent,ends.get(id)!);
  }
  function path(tip:string|undefined){
    const ids=new Set<string>();
    for(let id=tip;id;id=parents.get(id))ids.add(id);
    return ids.size===users.size?messages:messages.filter(m=>{
      const owner=m.role==="user"?m.id:m.replyTo??owners.get(m.id)?.id;
      return !owner || !users.has(owner) || ids.has(owner);
    });
  }
  return {users,owners,roots,families,last:last?.id,path,
    end:(id?:string)=>id&&ends.has(id)?ends.get(id):last?.id,
    before:(id:string)=>path(parents.get(id))};
}
