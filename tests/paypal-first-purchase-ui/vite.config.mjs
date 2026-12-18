import react from '@vitejs/plugin-react';
export default {plugins:[react()],build:{ssr:'tests/paypal-first-purchase-ui/entry.ts',outDir:'tests/paypal-first-purchase-ui/build',emptyOutDir:true}};
