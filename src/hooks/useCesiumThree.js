/**
 * Three.js + Cesium 集成工具
 * 将Three.js场景同步到Cesium中，实现3D模型的正确地理定位
 */
import * as THREE from "three";
import * as Cesium from "cesium";

/**
 * 创建Three.js + Cesium集成对象
 * @param {Cesium.Viewer} viewer - Cesium Viewer实例
 * @returns {Object} 集成API对象
 */
export function useCesiumThree(viewer) {
  // Three.js场景和相机
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();

  // 创建Three.js渲染器，使用Cesium的canvas
  const renderer = new THREE.WebGLRenderer({
    canvas: viewer.scene.canvas,
    context:
      viewer.scene.canvas.getContext("webgl2") ||
      viewer.scene.canvas.getContext("webgl"),
    alpha: true,
    antialias: true,
  });
  renderer.setSize(viewer.scene.canvas.width, viewer.scene.canvas.height);
  renderer.autoClear = false;

  // 添加环境光和方向光
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
  scene.add(ambientLight);

  const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
  directionalLight.position.set(1, 1, 1).normalize();
  scene.add(directionalLight);

  // 存储模型及其地理位置
  const models = new Map();

  /**
   * 将经纬度高度转换为Cesium Cartesian3坐标
   * @param {number} longitude - 经度（度）
   * @param {number} latitude - 纬度（度）
   * @param {number} height - 高度（米）
   * @returns {Cesium.Cartesian3}
   */
  function toCartesian3(longitude, latitude, height = 0) {
    return Cesium.Cartesian3.fromDegrees(longitude, latitude, height);
  }

  /**
   * 添加Three.js对象到场景中，并绑定到地理位置
   * @param {THREE.Object3D} object - Three.js对象
   * @param {number} longitude - 经度
   * @param {number} latitude - 纬度
   * @param {number} height - 高度（米）
   * @param {Object} options - 可选参数
   */
  function addObject(object, longitude, latitude, height = 0, options = {}) {
    const { scale = 1, rotationZ = 0 } = options;

    // 存储模型位置信息
    const modelInfo = {
      object,
      longitude,
      latitude,
      height,
      scale,
      rotationZ,
    };

    const id = Symbol("model");
    models.set(id, modelInfo);
    scene.add(object);

    // 立即更新一次位置
    updateObjectPosition(modelInfo);

    return id;
  }

  /**
   * 更新单个对象的位置（相对于相机）
   */
  function updateObjectPosition(modelInfo) {
    const { object, longitude, latitude, height, scale, rotationZ } = modelInfo;

    // 获取模型的世界坐标
    const position = toCartesian3(longitude, latitude, height);

    // 获取Cesium相机位置
    const cameraPosition = viewer.camera.positionWC;

    // 计算模型相对于相机的位置（Three.js使用右手坐标系）
    const relativePosition = Cesium.Cartesian3.subtract(
      position,
      cameraPosition,
      new Cesium.Cartesian3()
    );

    // 获取相机的变换矩阵
    const cameraTransform = viewer.camera.inverseViewMatrix;

    // 将相对位置转换到相机坐标系
    const localPosition = Cesium.Matrix4.multiplyByPoint(
      viewer.camera.viewMatrix,
      position,
      new Cesium.Cartesian3()
    );

    // 设置Three.js对象位置（注意坐标系转换：Cesium Y=Up, Three.js Y=Up）
    object.position.set(
      localPosition.x,
      localPosition.y,
      -localPosition.z // Cesium使用右手坐标系，Three.js也是，但视图方向相反
    );

    // 应用缩放
    object.scale.setScalar(scale);

    // 应用旋转
    object.rotation.z = rotationZ;

    // 计算模型的朝向（使其垂直于地表）
    const enuMatrix = Cesium.Transforms.eastNorthUpToFixedFrame(position);
    const rotationMatrix = Cesium.Matrix4.getRotation(
      enuMatrix,
      new Cesium.Matrix3()
    );

    // 提取旋转并应用到模型
    const quaternion = Cesium.Quaternion.fromRotationMatrix(rotationMatrix);
    // 这里简化处理，让模型保持直立
  }

  /**
   * 同步Three.js相机与Cesium相机
   */
  function syncCamera() {
    const cesiumCamera = viewer.camera;

    // 获取Cesium相机参数
    const fov = Cesium.Math.toDegrees(cesiumCamera.frustum.fovy);
    const aspect = cesiumCamera.frustum.aspectRatio;
    const near = cesiumCamera.frustum.near;
    const far = cesiumCamera.frustum.far;

    // 更新Three.js相机
    camera.fov = fov;
    camera.aspect = aspect;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();

    // 重置相机位置（Three.js相机始终在原点）
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
  }

  /**
   * 渲染循环中调用，更新并渲染Three.js场景
   */
  function render() {
    // 同步相机
    syncCamera();

    // 更新所有模型位置
    for (const modelInfo of models.values()) {
      updateObjectPosition(modelInfo);
    }

    // 清除深度缓冲，保留颜色缓冲（Cesium已渲染）
    renderer.clearDepth();

    // 渲染Three.js场景
    renderer.render(scene, camera);
  }

  /**
   * 移除模型
   */
  function removeObject(id) {
    const modelInfo = models.get(id);
    if (modelInfo) {
      scene.remove(modelInfo.object);
      models.delete(id);
    }
  }

  /**
   * 处理窗口大小变化
   */
  function resize() {
    const width = viewer.scene.canvas.width;
    const height = viewer.scene.canvas.height;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /**
   * 销毁资源
   */
  function destroy() {
    models.clear();
    renderer.dispose();
    scene.clear();
  }

  // 添加渲染钩子到Cesium
  const preRenderHandler = viewer.scene.preRender.addEventListener(() => {
    render();
  });

  // 监听窗口大小变化
  window.addEventListener("resize", resize);

  return {
    scene,
    camera,
    renderer,
    addObject,
    removeObject,
    resize,
    destroy,
    preRenderHandler,
  };
}
