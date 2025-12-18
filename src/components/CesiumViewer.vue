<template>
    <div class="viewer-wrapper">
        <div id="cesium-container"></div>
        <!-- 比例尺控件 -->
        <div class="scale-bar" id="scale-bar">
            <div class="scale-bar__line"></div>
            <div class="scale-bar__label" id="scale-label">0 km</div>
        </div>
        <!-- 缩放控件 -->
        <div class="zoom-controls">
            <button class="zoom-btn zoom-in" @click="zoomIn" title="放大">+</button>
            <button class="zoom-btn zoom-out" @click="zoomOut" title="缩小">−</button>
        </div>
        <!-- 地图罗盘容器（由 @cesium-extends/compass 插件渲染） -->
        <div id="compass-container"></div>
    </div>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Cesium, { GeoWTFS as GeoWTFSModule, ensureCesiumExt } from '../plugins/cesium-ext-loader'
import { useCesiumViewer } from '../hooks/useCesiumViewer'
import { useBasemapSwitcher } from '../hooks/useBasemapSwitcher'
import { useCesiumThree } from '../hooks/useCesiumThree'
import { useObjLoader } from '../hooks/useObjLoader'
import { mapTokens, proxyPrefixes, defaultBasemapId } from '../config/env'
import Compass from '@cesium-extends/compass'

const selectedBasemapId = ref(defaultBasemapId)
const basemapOptions = ref([])
const basemapLoading = ref(false)
const basemapError = ref('')

const ALLOWED_BASEMAP_IDS = new Set(['baidu-satellite'])
const TIANDITU_BASEMAP_IDS = new Set(['tianditu-imagery'])
let tiandituTerrainProvider = null
let tiandituTerrainActive = false
let removeSceneModeListener = null

const { viewer, initViewer, destroyViewer } = useCesiumViewer(Cesium)
if (mapTokens.cesiumToken) {
    Cesium.Ion.defaultAccessToken = mapTokens.cesiumToken
}
let basemapSwitcher = null
let geoWTFSCtor = null
let cesiumThree = null
const { createSimpleBuilding, loadObjModel } = useObjLoader()

const applyBasemap = async (id, params = {}) => {
    if (!basemapSwitcher) {
        return
    }
    basemapLoading.value = true
    basemapError.value = ''
    const { force = false } = params ?? {}
    try {
        await basemapSwitcher.setBasemap(id, { force })
        const viewerInstance = viewer.value
        if (viewerInstance) {
            syncTiandituExtras(viewerInstance, id)
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        basemapError.value = message
    } finally {
        basemapLoading.value = false
    }
}

const initializeGeoWTFS = (viewerInstance) => {
    const GeoWTFSCtor = GeoWTFSModule ?? Cesium.GeoWTFS ?? window.GeoWTFS ?? null

    if (!GeoWTFSCtor) {
        console.warn('GeoWTFS plugin is unavailable, Tianditu label layer will be skipped.')
        return null
    }

    const subdomains = ['0', '1', '2', '3', '4', '5', '6', '7']

    const wtfs = new GeoWTFSCtor({
        viewer: viewerInstance,
        subdomains,
        metadata: {
            boundBox: {
                minX: -180,
                minY: -90,
                maxX: 180,
                maxY: 90,
            },
            minLevel: 1,
            maxLevel: 20,
        },
        depthTestOptimization: true,
        dTOElevation: 15000,
        dTOPitch: Cesium.Math.toRadians(-70),
        aotuCollide: true,
        collisionPadding: [5, 10, 8, 5],
        serverFirstStyle: true,
        labelGraphics: {
            font: '28px sans-serif',
            fontSize: 28,
            fillColor: Cesium.Color.WHITE,
            scale: 0.5,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            showBackground: false,
            backgroundColor: Cesium.Color.RED,
            backgroundPadding: new Cesium.Cartesian2(10, 10),
            horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
            verticalOrigin: Cesium.VerticalOrigin.TOP,
            eyeOffset: Cesium.Cartesian3.ZERO,
            pixelOffset: new Cesium.Cartesian2(5, 5),
            disableDepthTestDistance: undefined,
        },
        billboardGraphics: {
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            eyeOffset: Cesium.Cartesian3.ZERO,
            pixelOffset: Cesium.Cartesian2.ZERO,
            alignedAxis: Cesium.Cartesian3.ZERO,
            color: Cesium.Color.WHITE,
            rotation: 0,
            scale: 1,
            width: 18,
            height: 18,
            disableDepthTestDistance: undefined,
        },
    })

    wtfs.getTileUrl = function getTileUrl() {
        return `${proxyPrefixes.tianditu ?? '/td'}/mapservice/GetTiles?lxys={z},{x},{y}&VERSION=1.0.0&tk=${mapTokens.tiandituToken}`
    }

    wtfs.getIcoUrl = function getIcoUrl() {
        return `${proxyPrefixes.tianditu ?? '/td'}/mapservice/GetIcon?id={id}&tk=${mapTokens.tiandituToken}`
    }

    wtfs.initTDT([
        { x: 6, y: 1, level: 2, boundBox: { minX: 90, minY: 0, maxX: 135, maxY: 45 } },
        { x: 7, y: 1, level: 2, boundBox: { minX: 135, minY: 0, maxX: 180, maxY: 45 } },
        { x: 6, y: 0, level: 2, boundBox: { minX: 90, minY: 45, maxX: 135, maxY: 90 } },
        { x: 7, y: 0, level: 2, boundBox: { minX: 135, minY: 45, maxX: 180, maxY: 90 } },
        { x: 5, y: 1, level: 2, boundBox: { minX: 45, minY: 0, maxX: 90, maxY: 45 } },
        { x: 4, y: 1, level: 2, boundBox: { minX: 0, minY: 0, maxX: 45, maxY: 45 } },
        { x: 5, y: 0, level: 2, boundBox: { minX: 45, minY: 45, maxX: 90, maxY: 90 } },
        { x: 4, y: 0, level: 2, boundBox: { minX: 0, minY: 45, maxX: 45, maxY: 90 } },
        { x: 6, y: 2, level: 2, boundBox: { minX: 90, minY: -45, maxX: 135, maxY: 0 } },
        { x: 6, y: 3, level: 2, boundBox: { minX: 90, minY: -90, maxX: 135, maxY: -45 } },
        { x: 7, y: 2, level: 2, boundBox: { minX: 135, minY: -45, maxX: 180, maxY: 0 } },
        { x: 5, y: 2, level: 2, boundBox: { minX: 45, minY: -45, maxX: 90, maxY: 0 } },
        { x: 4, y: 2, level: 2, boundBox: { minX: 0, minY: -45, maxX: 45, maxY: 0 } },
        { x: 3, y: 1, level: 2, boundBox: { minX: -45, minY: 0, maxX: 0, maxY: 45 } },
        { x: 3, y: 0, level: 2, boundBox: { minX: -45, minY: 45, maxX: 0, maxY: 90 } },
        { x: 2, y: 0, level: 2, boundBox: { minX: -90, minY: 45, maxX: -45, maxY: 90 } },
        { x: 0, y: 1, level: 2, boundBox: { minX: -180, minY: 0, maxX: -135, maxY: 45 } },
        { x: 1, y: 0, level: 2, boundBox: { minX: -135, minY: 45, maxX: -90, maxY: 90 } },
        { x: 0, y: 0, level: 2, boundBox: { minX: -180, minY: 45, maxX: -135, maxY: 90 } },
    ])

    return wtfs
}

const ensureTiandituLabel = (viewerInstance) => {
    if (geoWTFSCtor) {
        return
    }
    geoWTFSCtor = initializeGeoWTFS(viewerInstance)
}

const destroyTiandituLabel = () => {
    if (!geoWTFSCtor) {
        return
    }

    const cleanupEvent = (event) => {
        if (!event) {
            return
        }

        const listeners = Array.isArray(event._listeners) ? event._listeners : null
        const scopes = Array.isArray(event._scopes) ? event._scopes : null
        const hasRemovalApi = typeof event.removeEventListener === 'function'

        if (!listeners || listeners.length === 0) {
            return
        }

        let mutated = false
        const retainedListeners = []
        const retainedScopes = []

        for (let index = listeners.length - 1; index >= 0; index -= 1) {
            const listener = listeners[index]
            const scope = scopes ? scopes[index] : undefined

            if (typeof listener !== 'function') {
                retainedListeners.unshift(listener)
                if (scopes) {
                    retainedScopes.unshift(scope)
                }
                continue
            }

            const factorySource = listener.name ? listener.name.toLowerCase() : ''
            let bodySource = ''
            try {
                bodySource = String(listener).toLowerCase()
            } catch (error) {
                bodySource = ''
            }
            const matchesByScope = scope === geoWTFSCtor
            const matchesBySource = factorySource.includes('wtf') || bodySource.includes('wtf') || bodySource.includes('tianditu')

            if (!matchesByScope && !matchesBySource) {
                retainedListeners.unshift(listener)
                if (scopes) {
                    retainedScopes.unshift(scope)
                }
                continue
            }

            mutated = true
            if (hasRemovalApi) {
                try {
                    if (matchesByScope) {
                        event.removeEventListener(listener, scope)
                    } else {
                        event.removeEventListener(listener)
                    }
                } catch (error) {
                    console.warn('Failed to remove GeoWTFS listener.', error)
                }
            }
        }

        if (mutated && listeners) {
            listeners.length = 0
            for (const retained of retainedListeners) {
                listeners.push(retained)
            }
            if (scopes) {
                scopes.length = 0
                for (const retainedScope of retainedScopes) {
                    scopes.push(retainedScope)
                }
            }
        }
    }

    const wtfsViewer = geoWTFSCtor.viewer ?? geoWTFSCtor._viewer
    const scene = wtfsViewer?.scene
    const camera = scene?.camera

    cleanupEvent(camera?.moveStart)
    cleanupEvent(camera?.moveEnd)
    cleanupEvent(camera?.changed)
    cleanupEvent(camera?.moveStartEvent)
    cleanupEvent(camera?.moveEndEvent)
    cleanupEvent(camera?.preRender)
    cleanupEvent(scene?.preUpdate ?? scene?._preUpdate)
    cleanupEvent(scene?.postUpdate)
    cleanupEvent(scene?.preRender)
    cleanupEvent(scene?.postRender)
    cleanupEvent(scene?.globe?.tileLoadProgressEvent)
    cleanupEvent(scene?.postProcessStages?.onAfterExecute)
    cleanupEvent(wtfsViewer?.clock?.onTick)

    if (geoWTFSCtor.destroy) {
        try {
            geoWTFSCtor.destroy()
        } catch (error) {
            console.warn('Failed to destroy GeoWTFS instance.', error)
        }
    }

    geoWTFSCtor = null
}

const updateTiandituTerrainState = (viewerInstance) => {
    const isTianditu = TIANDITU_BASEMAP_IDS.has(selectedBasemapId.value)

    if (!isTianditu || !mapTokens.enableTiandituTerrain || !tiandituTerrainProvider) {
        tiandituTerrainActive = false
        return
    }

    if (viewerInstance.scene.mode === Cesium.SceneMode.SCENE3D) {
        if (!tiandituTerrainActive) {
            viewerInstance.terrainProvider = tiandituTerrainProvider
            tiandituTerrainActive = true
        }
    } else if (tiandituTerrainActive) {
        viewerInstance.terrainProvider = new Cesium.EllipsoidTerrainProvider()
        tiandituTerrainActive = false
    }
}

const syncTiandituExtras = (viewerInstance, basemapId) => {
    const isTianditu = TIANDITU_BASEMAP_IDS.has(basemapId)

    if (isTianditu) {
        ensureTiandituLabel(viewerInstance)
        tiandituTerrainProvider = mapTokens.enableTiandituTerrain ? viewerInstance.terrainProvider : null
        if (!tiandituTerrainProvider) {
            tiandituTerrainActive = false
        }
    } else {
        destroyTiandituLabel()
        tiandituTerrainProvider = null
        tiandituTerrainActive = false
    }

    updateTiandituTerrainState(viewerInstance)
}

/**
 * 添加调试坐标轴 (红:X/东, 绿:Y/北, 蓝:Z/上)
 * @param {Cesium.Viewer} viewerInstance 
 * @param {Cesium.Matrix4} matrix 变换矩阵
 * @param {Number} length 轴线长度(米)
 */
const addDebugAxes = (viewerInstance, matrix, length = 100) => {
    const axes = new Cesium.DebugModelMatrixPrimitive({
        modelMatrix: matrix,
        length: length,
        width: 3.0
    })
    viewerInstance.scene.primitives.add(axes)
    return axes
}

onMounted(async () => {
    ensureCesiumExt()
    const viewerInstance = await initViewer('cesium-container')
    //腾讯地图
    // const tencentImageryProvider = new Cesium.UrlTemplateImageryProvider({
    //     // 影像图 
    //     url: "https://p2.map.gtimg.com/sateTiles/{z}/{sx}/{sy}/{x}_{reverseY}.jpg?version=400",
    //     customTags: {
    //         sx: function (imageryProvider, x, y, level) { return x >> 4; },
    //         sy: function (imageryProvider, x, y, level) { return ((1 << level) - y) >> 4 }
    //     }
    // });
    //arcgis
    //     const arcGIsWebMapTile = new Cesium.WebMapTileServiceImageryProvider({
    //     url : 'https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/WMTS',
    //     layer: 'World_Imagery',
    //     style: 'default',
    //     format: 'image/jpeg',
    //     tileMatrixSetID: 'GoogleMapsCompatible',
    //     maximumLevel: 19,
    //     credit: new Cesium.Credit('© Esri', 'https://www.esri.com/')
    // });
    //osm
    // const osm = new Cesium.OpenStreetMapImageryProvider({
    //     url : 'https://a.tile.openstreetmap.org/'
    // });
    // 使用Cesium Ion默认底图
    try {
        const imageryProvider = await Cesium.IonImageryProvider.fromAssetId(2)
        viewerInstance.imageryLayers.addImageryProvider(imageryProvider)
    } catch (error) {
        console.warn('Failed to load Ion imagery, falling back to OSM:', error)
        // 回退到OpenStreetMap
        // 使用Cesium Ion卫星影像作为底图
        const satelliteProvider = await Cesium.IonImageryProvider.fromAssetId(2)
        viewerInstance.imageryLayers.addImageryProvider(satelliteProvider)
    }

    // 加载官方推荐的3D地形图
    try {
        const terrainProvider = await Cesium.createWorldTerrainAsync()
        viewerInstance.terrainProvider = terrainProvider
    } catch (error) {
        console.warn('Failed to load World Terrain:', error)
    }

    // 隐藏左下角logo
    if (viewerInstance._cesiumWidget?._creditContainer) {
        viewerInstance._cesiumWidget._creditContainer.style.display = 'none'
    }
    // 定位相机使建筑物显示在屏幕中心
    const buildingLon = 114.35
    const buildingLat = 30.52
    const buildingHeight = 25 // 建筑物中心高度
    const cameraDistance = 3000 // 相机到建筑物的距离

    // 建筑物位置
    const buildingCenter = Cesium.Cartesian3.fromDegrees(buildingLon, buildingLat, buildingHeight)

    // 使用lookAt确保建筑物在屏幕中心
    const heading = Cesium.Math.toRadians(0) // 朝北
    const pitch = Cesium.Math.toRadians(-10)  // 轻微俯角
    const range = cameraDistance             // 距离目标的距离

    viewerInstance.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(buildingLon, buildingLat - 0.027, cameraDistance),
        orientation: {
            heading: heading,
            pitch: pitch,
            roll: 0
        },
        duration: 2,
        complete: () => {
            // 飞行完成后精确对准建筑物中心
            viewerInstance.camera.lookAt(
                buildingCenter,
                new Cesium.HeadingPitchRange(heading, pitch, range)
            )
            // 解锁相机以允许用户操作
            viewerInstance.camera.lookAtTransform(Cesium.Matrix4.IDENTITY)
        }
    })

    // 加载OBJ文件夹中的3D模型（GLB格式，9个tile）
    // 地理坐标来自 metadata.xml: SRS=ENU:45.0081169,0.9996198
    // 解释: 纬度=45.0081169, 经度=0.9996198 (意大利北部区域)
    try {
        // 模型真实地理位置（从metadata.xml解析，向左下方平移100m）
        const modelLat = 45.0081169 - 0.000726  // 纬度向南平移约80m
        const modelLon = 0.9996198 - 0.00125 - 0.000609  // 经度向西平移约148m

        // 使用地形高度采样将模型贴到地面
        const terrainProvider = viewerInstance.terrainProvider
        const positions = [Cesium.Cartographic.fromDegrees(modelLon, modelLat)]

        // 获取地形高度
        let groundHeight = 0
        try {
            const sampledPositions = await Cesium.sampleTerrainMostDetailed(terrainProvider, positions)
            groundHeight = sampledPositions[0].height || 0
            console.log(`地形高度: ${groundHeight}米`)
        } catch (terrainError) {
            console.warn('地形采样失败，使用默认高度:', terrainError)
        }

        // 模型位置使用采样的地形高度
        const modelPosition = Cesium.Cartesian3.fromDegrees(modelLon, modelLat, groundHeight)

        // 计算模型的变换矩阵
        const modelHeading = Cesium.Math.toRadians(85) // 顺时针旋转90度
        const modelPitch = Cesium.Math.toRadians(90) // 放平模型
        const modelRoll = Cesium.Math.toRadians(0)
        const hpr = new Cesium.HeadingPitchRoll(modelHeading, modelPitch, modelRoll)

        // 创建位置变换矩阵
        let modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(
            modelPosition,
            hpr,
            Cesium.Ellipsoid.WGS84,
            Cesium.Transforms.localFrameToFixedFrameGenerator('east', 'north')
        )

        // 应用缩放因子（放大2%）来调整模型比例
        const scaleFactor = 1.3
        const scaleMatrix = Cesium.Matrix4.fromUniformScale(scaleFactor, new Cesium.Matrix4())
        modelMatrix = Cesium.Matrix4.multiply(modelMatrix, scaleMatrix, new Cesium.Matrix4())

        // 绘制地图坐标系 (ENU: 红=东, 绿=北, 蓝=上)
        const enuMatrix = Cesium.Transforms.eastNorthUpToFixedFrame(modelPosition)
        addDebugAxes(viewerInstance, enuMatrix, 150)

        // 加载9个tile的GLB模型
        const tiles = [
            'Tile_+000_+000', 'Tile_+000_+001', 'Tile_+000_+002',
            'Tile_+001_+000', 'Tile_+001_+001', 'Tile_+001_+002',
            'Tile_+002_+000', 'Tile_+002_+001', 'Tile_+002_+002'
        ]

        let loadedCount = 0
        const loadedModels = [] // 保存模型引用用于动态缩放

        for (const tileName of tiles) {
            try {
                const model = await Cesium.Model.fromGltfAsync({
                    url: `/models/OBJ/Data/${tileName}/${tileName}.glb`,
                    modelMatrix: modelMatrix,
                    scale: 1.0,
                    minimumPixelSize: 0, // 设为0以允许完全由scale控制大小
                    maximumScale: 100000
                })
                viewerInstance.scene.primitives.add(model)
                loadedModels.push(model)
                loadedCount++
            } catch (tileError) {
                console.warn(`Tile ${tileName} 加载失败:`, tileError)
            }
        }

        // 添加标签标注模型位置
        viewerInstance.entities.add({
            name: 'OBJ 3D模型',
            position: Cesium.Cartesian3.fromDegrees(modelLon, modelLat, 100),
            label: {
                text: 'OBJ 3D模型',
                font: '14pt sans-serif',
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                outlineWidth: 2,
                verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                pixelOffset: new Cesium.Cartesian2(0, -10),
                fillColor: Cesium.Color.LIME,
                outlineColor: Cesium.Color.BLACK
            }
        })

        console.log(`OBJ 3D模型加载成功 (${loadedCount}/9 tiles)`)
        console.log(`模型位置: 纬度=${modelLat}, 经度=${modelLon}`)

        // 模型保持固定大小，不随相机高度变化
        // 如果需要动态缩放，可以取消注释下面的代码
        /*
        const updateModelScale = () => {
            const cameraHeight = viewerInstance.camera.positionCartographic.height
            // 固定缩放比例为1.0，模型保持原始大小
            const scale = 1.0
            
            loadedModels.forEach(model => {
                if (model && !model.isDestroyed()) {
                    const scaleMatrix = Cesium.Matrix4.fromUniformScale(scale, new Cesium.Matrix4())
                    const newModelMatrix = Cesium.Matrix4.multiply(modelMatrix, scaleMatrix, new Cesium.Matrix4())
                    model.modelMatrix = newModelMatrix
                }
            })
        }
        
        viewerInstance.camera.changed.addEventListener(updateModelScale)
        updateModelScale()
        */

        // 更新相机位置飞到ODM模型位置（武汉）- 从西南向东北看，视角右移5m
        viewerInstance.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(114.2195 - 0.00008, 30.5628 + 0.00003, 145),
            orientation: {
                heading: Cesium.Math.toRadians(45),   // 朝东北
                pitch: Cesium.Math.toRadians(-50),    // 俯视35度
                roll: 0
            },
            duration: 3
        })

    } catch (modelError) {
        console.error('OBJ模型加载失败:', modelError)
    }

    // 加载ODM 3D模型
    try {
        // ODM模型中心位置（武汉地区）- 作为坐标系原点
        const odmLat = 30.563669527
        const odmLon = 114.220598

        // 获取模型中心位置的地形高度
        const odmTerrainProvider = viewerInstance.terrainProvider
        const odmPosition = Cesium.Cartographic.fromDegrees(odmLon, odmLat)
        const odmSampledPositions = await Cesium.sampleTerrainMostDetailed(odmTerrainProvider, [odmPosition])
        const odmGroundHeight = odmSampledPositions[0].height || 0

        // 模型中心作为坐标系原点（降低50米）
        const odmModelPosition = Cesium.Cartesian3.fromDegrees(odmLon, odmLat, odmGroundHeight - 45)

        // 初始化模型加载参数：绕X轴(红)逆时针旋转75度，绕Y轴(绿)顺时针旋转45度
        const odmHeading = Cesium.Math.toRadians(15)
        const odmPitch = Cesium.Math.toRadians(115)   // 绕Y轴顺时针旋转45度
        const odmRoll = Cesium.Math.toRadians(-75)   // 绕X轴逆时针旋转75度
        const odmHpr = new Cesium.HeadingPitchRoll(odmHeading, odmPitch, odmRoll)

        // 以模型中心为原点建立ENU坐标系
        let odmModelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(
            odmModelPosition,
            odmHpr,
            Cesium.Ellipsoid.WGS84,
            Cesium.Transforms.localFrameToFixedFrameGenerator('east', 'north')
        )

        // 缩放因子
        const odmScaleFactor = 1.0
        const odmScaleMatrix = Cesium.Matrix4.fromUniformScale(odmScaleFactor, new Cesium.Matrix4())
        odmModelMatrix = Cesium.Matrix4.multiply(odmModelMatrix, odmScaleMatrix, new Cesium.Matrix4())

        // 加载ODM GLB模型
        const odmModel = await Cesium.Model.fromGltfAsync({
            url: '/models/odm/odm_textured_model_geo.glb',
            modelMatrix: odmModelMatrix,
            scale: 1.0,
            minimumPixelSize: 0,
            maximumScale: 100000
        })

        viewerInstance.scene.primitives.add(odmModel)
        console.log('ODM 3D模型加载成功，坐标系原点:', odmLat, odmLon)

    } catch (odmError) {
        console.error('ODM模型加载失败:', odmError)
    }


    // 比例尺更新函数
    const updateScaleBar = () => {
        const scaleLabel = document.getElementById('scale-label')
        const scaleLine = document.querySelector('.scale-bar__line')
        if (!scaleLabel || !scaleLine) return

        // 获取相机高度
        const cameraHeight = viewerInstance.camera.positionCartographic.height

        // 根据相机高度估算比例尺显示的距离
        // 屏幕上100px对应的实际距离（简化计算）
        const canvas = viewerInstance.scene.canvas
        const fov = viewerInstance.camera.frustum.fov || Math.PI / 3
        const visibleWidth = 2 * cameraHeight * Math.tan(fov / 2)
        const metersPerPixel = visibleWidth / canvas.width
        const scaleDistance = metersPerPixel * 100 // 100px对应的距离

        // 格式化显示
        let displayText
        let adjustedWidth = 100

        if (scaleDistance >= 1000) {
            const km = scaleDistance / 1000
            // 取整到合适的数值
            const niceValues = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]
            const niceKm = niceValues.find(v => v >= km) || km
            adjustedWidth = Math.round(100 * niceKm / km)
            displayText = `${niceKm} km`
        } else if (scaleDistance >= 1) {
            const niceValues = [1, 2, 5, 10, 20, 50, 100, 200, 500]
            const niceM = niceValues.find(v => v >= scaleDistance) || Math.round(scaleDistance)
            adjustedWidth = Math.round(100 * niceM / scaleDistance)
            displayText = `${niceM} m`
        } else {
            displayText = `${scaleDistance.toFixed(1)} m`
        }

        scaleLabel.textContent = displayText
        scaleLine.style.width = `${Math.min(adjustedWidth, 200)}px`
    }

    // 监听相机变化更新比例尺
    viewerInstance.camera.changed.addEventListener(updateScaleBar)
    // 初始化 @cesium-extends/compass 罗盘插件
    const compass = new Compass(viewerInstance, {
        container: document.getElementById('compass-container')
    })

    // 初始更新
    setTimeout(updateScaleBar, 100)

    return

    const env = {
        tiandituToken: mapTokens.tiandituToken,
        enableTiandituTerrain: mapTokens.enableTiandituTerrain,
        mapboxToken: mapTokens.mapboxToken,
        gaodeKey: mapTokens.gaodeKey,
        tencentKey: mapTokens.tencentKey,
        baiduAk: mapTokens.baiduAk,
        proxyPrefixes,
    }

    basemapSwitcher = useBasemapSwitcher({ Cesium, viewer: viewerInstance, env })
    basemapOptions.value = basemapSwitcher.options.filter((option) => ALLOWED_BASEMAP_IDS.has(option.id))

    if (basemapOptions.value.length === 0) {
        basemapError.value = 'No available basemap providers.'
        return
    }

    if (!ALLOWED_BASEMAP_IDS.has(selectedBasemapId.value)) {
        selectedBasemapId.value = basemapOptions.value[0].id
    }

    await applyBasemap(selectedBasemapId.value)

    const handleMorphComplete = () => {
        updateTiandituTerrainState(viewerInstance)
    }
    viewerInstance.scene.morphComplete.addEventListener(handleMorphComplete)
    removeSceneModeListener = () => {
        viewerInstance.scene.morphComplete.removeEventListener(handleMorphComplete)
    }

    viewerInstance.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(103.84, 31.15, 17850000),
        orientation: {
            heading: Cesium.Math.toRadians(0),
            pitch: Cesium.Math.toRadians(-89.74026687972041),
            roll: Cesium.Math.toRadians(0),
        },
    })

})

watch(selectedBasemapId, (next, prev) => {
    if (next === prev) return

    if (!ALLOWED_BASEMAP_IDS.has(next)) {
        selectedBasemapId.value = basemapOptions.value[0]?.id ?? next
        return
    }

    void applyBasemap(next)
})

// 缩放控件函数
const zoomIn = () => {
    const viewerInstance = viewer.value
    if (!viewerInstance) return
    const camera = viewerInstance.camera
    const cameraHeight = camera.positionCartographic.height
    // 放大：将相机高度减少到原来的一半
    const newHeight = Math.max(cameraHeight * 0.5, 50) // 最小50米
    camera.zoomIn(cameraHeight - newHeight)
}

const zoomOut = () => {
    const viewerInstance = viewer.value
    if (!viewerInstance) return
    const camera = viewerInstance.camera
    const cameraHeight = camera.positionCartographic.height
    // 缩小：将相机高度增加到原来的两倍
    const newHeight = Math.min(cameraHeight * 2, 50000000) // 最大5000万米
    camera.zoomOut(newHeight - cameraHeight)
}


onBeforeUnmount(() => {
    removeSceneModeListener?.()
    removeSceneModeListener = null
    basemapSwitcher?.destroy()
    basemapSwitcher = null
    destroyTiandituLabel()
    tiandituTerrainProvider = null
    tiandituTerrainActive = false
    destroyViewer()
})
</script>

<style scoped lang="less">
.viewer-wrapper {
    position: relative;
    width: 100%;
    height: 100vh;
}

#cesium-container {
    width: 100%;
    height: 100%;
}

.basemap-control {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    background: rgba(0, 0, 0, 0.45);
    border-radius: 6px;
    color: #fff;
    font-size: 14px;
    backdrop-filter: blur(4px);
}

.basemap-control__label {
    font-weight: 600;
}

.basemap-control__select {
    padding: 4px 8px;
    border-radius: 4px;
    border: none;
    font-size: 14px;
}

.basemap-status {
    font-size: 12px;
}

.basemap-status--error {
    color: #ffadad;
}

:deep(.cesium-viewer-toolbar),
:deep(.cesium-viewer-animationContainer),
:deep(.cesium-viewer-timelineContainer) {
    display: none;
}

/* 比例尺样式 */
.scale-bar {
    position: absolute;
    bottom: 30px;
    left: 20px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    pointer-events: none;
    z-index: 1000;
}

.scale-bar__line {
    width: 100px;
    height: 4px;
    background: linear-gradient(to right, #fff 0%, #fff 50%, #333 50%, #333 100%);
    border: 1px solid rgba(0, 0, 0, 0.5);
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
}

.scale-bar__label {
    margin-top: 4px;
    font-size: 12px;
    font-weight: bold;
    color: #fff;
    text-shadow: 1px 1px 2px rgba(0, 0, 0, 0.8), -1px -1px 2px rgba(0, 0, 0, 0.8);
}

/* 缩放控件样式 */
.zoom-controls {
    position: absolute;
    right: 20px;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    flex-direction: column;
    gap: 2px;
    z-index: 100;
}

.zoom-btn {
    width: 36px;
    height: 36px;
    background: rgba(48, 51, 54, 0.9);
    border: 1px solid rgba(255, 255, 255, 0.2);
    color: #fff;
    font-size: 20px;
    font-weight: bold;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all 0.2s ease;

    &:hover {
        background: rgba(72, 76, 80, 0.95);
        border-color: rgba(255, 255, 255, 0.4);
    }

    &:active {
        background: rgba(32, 34, 36, 0.95);
        transform: scale(0.95);
    }
}

.zoom-in {
    border-radius: 4px 4px 0 0;
}

.zoom-out {
    border-radius: 0 0 4px 4px;
}

/* 罗盘插件容器 */
#compass-container {
    position: absolute;
    top: 20px;
    right: 20px;
    z-index: 100;
}
</style>
