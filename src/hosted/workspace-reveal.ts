/** Authentication/role loading owns the splash; independent data reads never delay the verified shell. */
export function workspaceRevealDelay(_: {
 now:number;started:number;workspaceAt:number;primaryPending:boolean;reducedMotion:boolean;
}){ return 0; }
