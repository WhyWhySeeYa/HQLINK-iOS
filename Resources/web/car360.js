/* 红旗LINK · 2.5D 白底棚拍展台：复用 3D 车模实时渲染，任意角度连续旋转、无变形/无残影 */
(function () {
  if (typeof window.Car3D !== 'function') return;
  var origCar3D = window.Car3D;
  window.Car3D = function (canvas) {
    var api = origCar3D(canvas);
    if (!api) return api;
    api.setPano = function (on) {
      window.__HQL_PANO_ACTIVE = false;
      if (api.setStudio25) api.setStudio25(!!on);
      return api;
    };
    api.isPano = function () { return api.isStudio25 ? api.isStudio25() : false; };
    return api;
  };
})();
