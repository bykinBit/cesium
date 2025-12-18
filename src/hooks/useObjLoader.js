/**
 * OBJ模型加载器
 * 使用Three.js的OBJLoader加载OBJ格式的3D模型
 */
import * as THREE from "three";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";

/**
 * 加载OBJ模型（含材质）
 * @param {string} objUrl - OBJ文件URL
 * @param {string} mtlUrl - MTL材质文件URL（可选）
 * @param {Object} options - 可选参数
 * @returns {Promise<THREE.Group>} 加载完成的Three.js Group对象
 */
export async function loadObjModel(objUrl, mtlUrl = null, options = {}) {
  const {
    scale = 1,
    position = { x: 0, y: 0, z: 0 },
    rotation = { x: 0, y: 0, z: 0 },
  } = options;

  return new Promise((resolve, reject) => {
    const objLoader = new OBJLoader();

    const onLoad = (object) => {
      // 应用缩放
      object.scale.setScalar(scale);

      // 应用位置
      object.position.set(position.x, position.y, position.z);

      // 应用旋转
      object.rotation.set(rotation.x, rotation.y, rotation.z);

      // 确保所有子对象都能投射和接收阴影
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      resolve(object);
    };

    const onError = (error) => {
      console.error("OBJ加载失败:", error);
      reject(error);
    };

    // 如果有材质文件，先加载材质
    if (mtlUrl) {
      const mtlLoader = new MTLLoader();

      // 设置材质资源路径
      const mtlPath = mtlUrl.substring(0, mtlUrl.lastIndexOf("/") + 1);
      mtlLoader.setPath(mtlPath);

      const mtlFilename = mtlUrl.substring(mtlUrl.lastIndexOf("/") + 1);

      mtlLoader.load(
        mtlFilename,
        (materials) => {
          materials.preload();
          objLoader.setMaterials(materials);
          objLoader.load(objUrl, onLoad, undefined, onError);
        },
        undefined,
        (error) => {
          console.warn("MTL加载失败，使用默认材质:", error);
          // 材质加载失败时，仍然尝试加载OBJ
          objLoader.load(objUrl, onLoad, undefined, onError);
        }
      );
    } else {
      // 没有材质文件，直接加载OBJ
      objLoader.load(objUrl, onLoad, undefined, onError);
    }
  });
}

/**
 * 创建简单的建筑物模型（不依赖外部文件）
 * 用于演示目的
 * @param {Object} options - 可选参数
 * @returns {THREE.Group} 建筑物模型
 */
export function createSimpleBuilding(options = {}) {
  const {
    width = 30,
    depth = 20,
    height = 16,
    roofHeight = 4,
    baseColor = 0x808080,
    upperColor = 0xcccccc,
    roofColor = 0x4a4a50,
  } = options;

  const group = new THREE.Group();

  // 基础层材质
  const baseMaterial = new THREE.MeshLambertMaterial({ color: baseColor });

  // 上层材质
  const upperMaterial = new THREE.MeshLambertMaterial({ color: upperColor });

  // 屋顶材质
  const roofMaterial = new THREE.MeshLambertMaterial({ color: roofColor });

  // 基础层（地面层）
  const baseGeometry = new THREE.BoxGeometry(width, height * 0.5, depth);
  const baseMesh = new THREE.Mesh(baseGeometry, baseMaterial);
  baseMesh.position.y = height * 0.25;
  group.add(baseMesh);

  // 上层（稍小的设置）
  const upperWidth = width * 0.8;
  const upperDepth = depth * 0.8;
  const upperGeometry = new THREE.BoxGeometry(
    upperWidth,
    height * 0.5,
    upperDepth
  );
  const upperMesh = new THREE.Mesh(upperGeometry, upperMaterial);
  upperMesh.position.y = height * 0.75;
  group.add(upperMesh);

  // 屋顶（金字塔形）
  const roofGeometry = new THREE.ConeGeometry(
    Math.max(upperWidth, upperDepth) * 0.7,
    roofHeight,
    4
  );
  const roofMesh = new THREE.Mesh(roofGeometry, roofMaterial);
  roofMesh.position.y = height + roofHeight * 0.5;
  roofMesh.rotation.y = Math.PI / 4; // 旋转45度使边对齐
  group.add(roofMesh);

  // 设置阴影
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return group;
}

/**
 * 使用OBJ加载器的Vue组合式API
 */
export function useObjLoader() {
  const loadedModels = new Map();

  /**
   * 加载并缓存模型
   */
  async function load(objUrl, mtlUrl = null, options = {}) {
    const cacheKey = `${objUrl}:${mtlUrl || "no-mtl"}`;

    if (loadedModels.has(cacheKey)) {
      // 返回缓存模型的克隆
      return loadedModels.get(cacheKey).clone();
    }

    const model = await loadObjModel(objUrl, mtlUrl, options);
    loadedModels.set(cacheKey, model);
    return model.clone();
  }

  /**
   * 清除缓存
   */
  function clearCache() {
    loadedModels.forEach((model) => {
      model.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (child.material.dispose) {
            child.material.dispose();
          }
        }
      });
    });
    loadedModels.clear();
  }

  return {
    load,
    loadObjModel,
    createSimpleBuilding,
    clearCache,
  };
}
