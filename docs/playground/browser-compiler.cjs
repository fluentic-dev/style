const path = require('node:path');
const evaluator = path.resolve(__dirname, '../../packages/style/compiler/transform/evaluator');

// The playground supplies virtual modules. It uses evaluateResolvedNode from
// tracer.ts, but the disk tracer and its dependencies only run in Node.
module.exports = {
  apply(compiler) {
    const diskImports = /^(node:crypto|\.\.\/\.\.\/utils\/file_resolver|\.\/metadata_cache)$/;
    new compiler.webpack.NormalModuleReplacementPlugin(diskImports, (resource) => {
      if (resource.context === evaluator) {
        resource.request = require.resolve('./disk-tracer-unavailable.cjs');
      }
    }).apply(compiler);
  },
};
