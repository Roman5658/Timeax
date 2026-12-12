const minimumAnimationMs=3000;
const primaryGraceMs=5000;

/** Presentation only: callers keep rendering and start their reads independently. */
export function workspaceRevealDelay({
 now,started,workspaceAt,primaryPending,reducedMotion,
}:{
 now:number;started:number;workspaceAt:number;primaryPending:boolean;reducedMotion:boolean;
}){
 const animationEnd=reducedMotion?started:started+minimumAnimationMs;
 const revealAt=primaryPending?Math.max(animationEnd,workspaceAt+primaryGraceMs):animationEnd;
 return Math.max(0,revealAt-now);
}
