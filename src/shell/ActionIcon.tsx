// OneEarth V1.7 RC1 §04. Only product actions used here are bundled.
const paths = {
  "open-canvas": "M4 5h16v14H4zM10 5v14M13 12h4.5m-2-2 2 2-2 2",
  "return-to-chat": "M4 5h16v14H4zM10 5v14M17.5 12H13m2-2-2 2 2 2",
  "maximize": "M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6",
  "minimize": "M14 5v5h5M20 4l-6 6M10 19v-5H5M4 20l6-6",
  "pin-result": "M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5ZM12 14v6",
  "unpin-result": "M9 4h6l-.7 3.5M17 14H7v-2l2.2-2.2M12 14v6M4 4l16 16",
  "pin": "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  "data": "M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5",
} as const;

export function ActionIcon({name,size=16}:{name:keyof typeof paths;size?:number}){
  return <svg data-icon={name} aria-hidden="true" focusable="false" width={size} height={size}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
