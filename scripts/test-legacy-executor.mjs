// Explicit test-only dependency injection. Product launchers never import this.
import {registerHooks} from "node:module";
import {validatePgTestDsnEnvironment} from "./testing/pg-test-dsn.mjs";
validatePgTestDsnEnvironment(process.env);
// A test must install its own spatial endpoint. Never inherit a deployment or fall back to the shared port.
process.env.ONEEARTH_SPATIAL_URL = "about:blank";
const real=new URL("../server/executor.ts",import.meta.url).href;
const fixture=new URL("./testing/legacy-model-executor.mjs",import.meta.url).href;
registerHooks({resolve(specifier,context,next){
 const resolved=next(specifier,context);
 return resolved.url===real&&context.parentURL!==fixture?{...resolved,url:fixture}:resolved;
}});
