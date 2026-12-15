function unavailable() {
  throw new Error('The browser playground resolves virtual modules only.');
}

exports.createHash = unavailable;
exports.clearResolverCache = unavailable;
exports.resolveFile = unavailable;
exports.createTraceMetadataCache = unavailable;
exports.prepareImportPath = unavailable;
exports.resolveImportPath = unavailable;
