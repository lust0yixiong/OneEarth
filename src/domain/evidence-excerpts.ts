/** Literal source windows; missing excerpts never establish absence in the full source. */
export type EvidenceScope={dsKey?:string;paperId?:string;rqId?:string;datasetId?:string;language?:string;region?:string;role?:string};
export type EvidenceExcerpt={label:string;block?:string;quote:string;start:number;end:number;sourceLength:number;partial:boolean;source:EvidenceScope&{page:number;pageKind:"tab-index";label:string;block?:string;start:number;end:number}};
