import express from 'express';
import {paperInternalRouter} from '../paper-internal.ts';
const app=express();
app.use((_req,res,next)=>{res.set("X-OneEarth-Service","spatial");next()});
app.use(paperInternalRouter({anchorPublication:()=>({state:'unavailable'})}));
const s=app.listen(0,"127.0.0.1",()=>process.send({port:s.address().port}));
process.on('disconnect',()=>{s.closeAllConnections();s.close()});
