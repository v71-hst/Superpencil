declare module 'imagetracerjs' {
  const ImageTracer: { imagedataToSVG(data: ImageData, options?: Record<string, any>): string; imagedataToTracedata(data: ImageData, options?: Record<string, any>): any };
  export default ImageTracer;
}
