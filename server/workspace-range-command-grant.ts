/** Server write grants are complete canonical commands. These finite literals
 * are not an intent recognizer: free text may expose a target for confirmation
 * but never acquires a write grant by matching a prefix or a few words. */
const adoptCommands=new Set([
 "采用当前选格","请采用当前选格","采用当前选格作为研究范围","把当前选格作为研究范围","请把当前选格作为研究范围",
 "请把当前选中的这一格作为接下来研究的范围","请把地图上刚选的这一格作为接下来研究的范围","adopt current cell as research range",
]);
const clearCommands=new Set(["清除当前研究范围","清除研究范围","请清除当前研究范围","请清除研究范围","请清除当前会话的研究范围","clear current research range","clear research range"]);
function canonicalCommand(question:string){
 const text=question.normalize("NFKC").trim().toLowerCase();
 return /[。.!！]$/u.test(text)?text.slice(0,-1):text;
}
export const grantsWorkspaceRangeAdoption=(question:string)=>adoptCommands.has(canonicalCommand(question));
export const grantsWorkspaceRangeClear=(question:string)=>clearCommands.has(canonicalCommand(question));
