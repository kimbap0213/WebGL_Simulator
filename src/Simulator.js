"use strict";

var canvas;
var gl;
var program, waterProgram;

var points = [];
var normals = [];
var joints = [];
var weights = [];
var coords = [];
var materials = [];

var nodes = [];
var animations = [];
var animationsLengths = [];
var jointsIndices = [];

var normalBuffer, vertexBuffer;
var vPosition, vNormal;

var waterPosition;
var waterPositionBuffer;

var jointBuffer, weightBuffer;
var vJoint, vWeight;

var coordBuffer, materialBuffer;
var vCoord, vMaterial;

var nodesLoc;

var projectionMatrix = ortho(-150, 150, -150, 150, -1000, 1000);

var lightDiffuse = vec4(1.0, 1.0, 1.0, 1.0);
var lightSpecular = vec4(1.0, 1.0, 1.0, 1.0);

var light, lightLoc, waterLightLoc;
var eye, eyeLoc, waterEyeLoc;
var modelViewMatrixLoc, modelViewMatrix;
var waterModelViewMatrixLoc, nowTimeLoc, trailsLoc, offsetLoc;
var at = vec3(0.0, 100.0, 0.0);
var up = vec3(0.0, 1.0, 0.0);

var eyeRotation = vec2(0.0, 0.0);
var lightRotation = vec2(0.0, 0.0);

let modelingByte = [];
let modelJson;
let bufferViewer;

var inverseBindMatrices = [];
var nodeArray = [];

var waterPlaneSize = 1000.0;
var waterPlanePoints = [];

function addPlaneVertex(coord, size) {
    waterPlanePoints.push(vec3(coord[0], 0, coord[1]));
    waterPlanePoints.push(vec3(coord[0] - size, 0, coord[1]));
    waterPlanePoints.push(vec3(coord[0] - size, 0, coord[1] - size));
    waterPlanePoints.push(vec3(coord[0], 0, coord[1]));
    waterPlanePoints.push(vec3(coord[0] - size, 0, coord[1] - size));
    waterPlanePoints.push(vec3(coord[0], 0, coord[1] - size));
}

function initWaterPlane(divide) {
    var factor = 2.0 * waterPlaneSize / divide;
    for (let i = 0; i < divide; ++i) {
        for (let j = 0; j < divide; ++j) {
            addPlaneVertex(vec2(waterPlaneSize - factor * i, waterPlaneSize - factor * j), factor);
        }
    }

    console.log(waterPlanePoints);
}

window.onload = function waitFile() {
    document.getElementById('modeling').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            init();
            setModeling(event.target.result);
        }
        reader.readAsArrayBuffer(file);
    })
}

async function setModeling(buffer) {

    modelingByte = [];

    const decoder = new TextDecoder('utf-8');
    const view = new DataView(buffer);

    const magic = view.getUint32(0, true);
    console.log("magic: " + magic);

    const jsonLength = view.getUint32(12, true);
    const jsonBytes = new Uint8Array(buffer, 20, jsonLength);
    const jsonText = decoder.decode(jsonBytes);
    modelJson = JSON.parse(jsonText);

    modelingByte.push(jsonBytes);
    
    const binOffset = 20 + jsonLength;
    const binLength = view.getUint32(binOffset, true);
    const binData = buffer.slice(binOffset + 8, binOffset + 8 + binLength);

    modelingByte.push(binData);

    console.log(modelJson);

    await initMaterials();
    initVertices();
    initNodes();
    initAnimation();
    initBuffer();

    render();
}

function initBuffer() {
    vertexBuffer = gl.createBuffer();
    normalBuffer = gl.createBuffer();
    jointBuffer = gl.createBuffer();
    weightBuffer = gl.createBuffer();
    coordBuffer = gl.createBuffer();
    materialBuffer = gl.createBuffer();

    vPosition = gl.getAttribLocation(program, "vPosition");
    vNormal = gl.getAttribLocation(program, "vNormal");
    vJoint = gl.getAttribLocation(program, "vJoint");
    vWeight = gl.getAttribLocation(program, "vWeight");
    vCoord = gl.getAttribLocation(program, "vCoord");
    vMaterial = gl.getAttribLocation(program, "vMaterial");

    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vPosition, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vPosition);

    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(normals), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vNormal, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vNormal);
    
    gl.bindBuffer(gl.ARRAY_BUFFER, jointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(joints), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vJoint, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vJoint);

    gl.bindBuffer(gl.ARRAY_BUFFER, weightBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(weights), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vWeight, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vWeight);

    gl.bindBuffer(gl.ARRAY_BUFFER, coordBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(coords), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vCoord, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vCoord);

    gl.bindBuffer(gl.ARRAY_BUFFER, materialBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(materials), gl.STATIC_DRAW);
    gl.vertexAttribPointer(vMaterial, 1, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vMaterial);
}

function initAnimation() {

    for (let i = 0; i < modelJson.animations.length; ++i) {
        var channels = modelJson.animations[i].channels;
        var samplers = modelJson.animations[i].samplers;
        var tmp = [];
        tmp.length = nodes.length;
        var maxLen = 0;

        for (let i = 0; i < channels.length; ++i) {
            var sampler = samplers[channels[i].sampler];
            var input = getBufferFromAcc(sampler.input);
            var output = getBufferFromAcc(sampler.output);
            var target = channels[i].target;
            
            if (!tmp[target.node]) {
                tmp[target.node] = [];
                tmp[target.node].length = 3;
            }

            switch(target.path) {
                case "translation":
                    tmp[target.node][0] = [input, output];
                    break;
                case "rotation":
                    tmp[target.node][1] = [input, output];
                    break;
                case "scale":
                    tmp[target.node][2] = [input, output];
                    break;
                default:
                    console.error(channels[i].sampler);
                    return;
            }

            if (maxLen < output.length)
                maxLen = output.length;
        }
        animations.push(tmp);
        animationsLengths.push(maxLen);
    }
}

function invokeAnimation(idx, time) {
    var anim = animations[idx];
    initNodes(anim, time);
}

async function initMaterials() {
    var mat = modelJson.materials;
    var gl_textures = [gl.TEXTURE0, gl.TEXTURE1, gl.TEXTURE2, gl.TEXTURE3, gl.TEXTURE4, gl.TEXTURE5]
    var textures = [];
    var idx = [];

    for (let i = 0; i < mat.length; ++i) {
        var img = await getImage(i);
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        img.close();
        textures.push(tex);
        idx.push(i);
    }

    for (let i = 0; i < mat.length; ++i) {
        gl.activeTexture(gl_textures[i]);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
    }
    
    gl.uniform1iv(gl.getUniformLocation(program, 'textures'), flatten(idx));
}

let tris = 0;

function setVertex(p, n, j, w, c, m, i, idx) {
    for (let k = 0; k < 3; ++k) {
        var target = i[idx + k];

        points.push(p[target]);
        normals.push(n[target]);
        coords.push(c[target]);
        materials.push(m);
        joints.push(j[target]);
        weights.push(w[target]);
    }

    tris++;
}

function initVertices() {
    var meshes = modelJson.meshes;
    tris = 0;

    for (let i = 0; i < meshes.length; ++i) {
        var prim = meshes[i].primitives[0];
        var points = getBufferFromAcc(prim.attributes.POSITION);
        var normals = getBufferFromAcc(prim.attributes.NORMAL);
        var joints = getBufferFromAcc(prim.attributes.JOINTS_0);
        var weights = getBufferFromAcc(prim.attributes.WEIGHTS_0);
        var coords = getBufferFromAcc(prim.attributes.TEXCOORD_0);
        var indices = getBufferFromAcc(prim.indices);
        var material = prim.material;

        for (let j = 0; j < indices.length; j += 3) {
            setVertex(points, normals, joints, weights, coords, material, indices, j);
        }
    }

    console.log(`tris: ${tris}`);
}

function addNode(matrix, idx) {
    var jointIdx = jointsIndices.indexOf(idx);
    if (jointIdx !== -1) {
        nodes[jointIdx] = mult(matrix, inverseBindMatrices[jointIdx]);
    }
}

function initNodes(anim, time) {
    inverseBindMatrices = getBufferFromAcc(modelJson.skins[0].inverseBindMatrices);
    jointsIndices = modelJson.skins[0].joints;
    nodeArray = modelJson.nodes;

    nodes = [];
    nodes.length = jointsIndices.length;

    var idx = modelJson.scenes[0].nodes[0];

    setNodes(idx, nodeArray, mat4(), anim, time);
}

function setNodes(idx, nodeArray, matrix, anim, time) {
    var node = nodeArray[idx];

    if (anim && anim[idx]) {
        if (anim[idx][0][1][time])
            matrix = mult(matrix, translate(anim[idx][0][1][time]));
        if (anim[idx][1][1][time])
            matrix = mult(matrix, quaternion(anim[idx][1][1][time]));
        if (anim[idx][2][1][time])
            matrix = mult(matrix, scalev(anim[idx][2][1][time]));
    }
    else {
        if (node.translation)
            matrix = mult(matrix, translate(node.translation));
        if (node.rotation)
            matrix = mult(matrix, quaternion(node.rotation));
        if (node.scale)
            matrix = mult(matrix, scalev(node.scale));
    }

    addNode(matrix, idx);

    if (node.children) {
        for (let i = 0; i < node.children.length; ++i) {
            setNodes(node.children[i], nodeArray, matrix, anim, time);
        }
    }
}

function getBufferFromAcc(idx) {
    var acc = modelJson.accessors[idx];
    var view = modelJson.bufferViews[acc.bufferView];
    var buffer = modelingByte[1].slice(view.byteOffset, view.byteOffset + view.byteLength);
    var bytes;

    switch (acc.componentType) {
        case 5120:
            bytes = new Int8Array(buffer);
            break;
        case 5121:
            bytes = new Uint8Array(buffer);
            break;
        case 5122:
            bytes = new Int16Array(buffer);
            break;
        case 5123:
            bytes = new Uint16Array(buffer);
            break;
        case 5125:
            bytes = new Uint32Array(buffer);
            break;
        case 5126:
            bytes = new Float32Array(buffer);
            break;
        default:
            console.error(acc);
            return null;
    }

    var arr = [];

    switch (acc.type) {
        case "SCALAR":
            return bytes;
        case "VEC2":
            for (let i = 0; i < bytes.length; i += 2) 
                arr.push(vec2(bytes[i], bytes[i + 1]));
            break;
        case "VEC3":
            for (let i = 0; i < bytes.length; i += 3) 
                arr.push(vec3(bytes[i], bytes[i + 1], bytes[i + 2]));
            break;
        case "VEC4":
            for (let i = 0; i < bytes.length; i += 4) 
                arr.push(vec4(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]));
            break;
        case "MAT4":
            for (let i = 0; i < bytes.length; i += 16)
                arr.push(toMat4(bytes, i));
            break;
        default:
            console.error(acc);
            return null;
    }

    return arr;
}

async function getImage(idx) {
    var image = modelJson.images[idx];
    var mimeType = image.mimeType;
    var start = modelJson.bufferViews[image.bufferView].byteOffset;
    var length = modelJson.bufferViews[image.bufferView].byteLength;
    var bytes = new Uint8Array(modelingByte[1].slice(start, start + length));
    var blob = new Blob([bytes], { type: mimeType });
    return await createImageBitmap(blob);
}

function flattenMat4(arr) {
    var tmp = new Float32Array(arr.length * 16);

    for (let i = 0; i < arr.length; ++i)
        for (let j = 0; j < 4; ++j)
            for (let k = 0; k < 4; ++k)
                tmp[i * 16 + j + k * 4] = arr[i][j][k];

    return tmp;
}

function toMat4(arr, idx) {
    return mat4(arr[idx], arr[idx + 4], arr[idx + 8], arr[idx + 12],
                arr[idx + 1], arr[idx + 5], arr[idx + 9], arr[idx + 13],
                arr[idx + 2], arr[idx + 6], arr[idx + 10], arr[idx + 14],
                arr[idx + 3], arr[idx + 7], arr[idx + 11], arr[idx + 15]);
}

function quaternion(q) {
    var x = q[0];
    var y = q[1];
    var z = q[2];
    var w = q[3];
    return mat4(1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 0,
                2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 0,
                2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y), 0,
                0, 0, 0, 1);
}

function scalev(v) {
    return scalem(v[0], v[1], v[2]);
}

function init() {
    canvas = document.getElementById("gl-canvas");

    gl = WebGLUtils.setupWebGL(canvas);

    if (!gl) { alert("WebGL isn't available"); }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.8, 0.9, 1.0, 1.0);

    gl.enable(gl.DEPTH_TEST);

    program = initShaders(gl, "vertex-shader", "fragment-shader");
    waterProgram = initShaders(gl, "water-vertex-shader", "water-fragment-shader");
    
    gl.useProgram(waterProgram);
    waterPositionBuffer = gl.createBuffer();
    waterPosition = gl.getAttribLocation(waterProgram, "vPosition");

    initWaterPlane(200);
    gl.bindBuffer(gl.ARRAY_BUFFER, waterPositionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(waterPlanePoints), gl.STATIC_DRAW);
    gl.vertexAttribPointer(waterPosition, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(waterPosition);

    gl.useProgram(program);

    setUniformLocation();
    setConstant();

    addEvent();
}

var t = 0;
var nowTime = 0.0;
var tmp = [vec3(0.0, 0.0, 0.2), vec3(10, 10, 1.0)];
var speed = 75.0;

function getCoord(idx) {
    
    var jointIdx = jointsIndices.indexOf(idx);
    if (jointIdx !== -1) {
        return vec2(nodes[jointIdx][0][3], nodes[jointIdx][2][3])
    }
}

function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    invokeAnimation(0, t)
    gl.uniformMatrix4fv(nodesLoc, false, flattenMat4(nodes));

    t = (t + 1) % animationsLengths[0];
    nowTime += 1.0 / 60.0;

    updateEyePosition();
    updateLightPosition();

    var offset = vec2(0.0, -nowTime * speed);
    gl.useProgram(waterProgram);
    gl.uniform1f(nowTimeLoc, nowTime);
    gl.uniform2fv(offsetLoc, flatten(offset));
    tmp = tmp.filter((item) => item[2] < nowTime + 15.0);
    
    if (t == 50) {
        var coord = getCoord(61);
        coord[1] -= offset[1];
        tmp.push(vec3(coord[0], coord[1], nowTime));
        console.log(coord);
    }
    else if (t == 15) {
        var coord = getCoord(56);
        coord[1] -= offset[1];
        tmp.push(vec3(coord[0], coord[1], nowTime));
        console.log(coord);
    }
    gl.uniform3fv(trailsLoc, flatten(tmp));
    gl.bindBuffer(gl.ARRAY_BUFFER, waterPositionBuffer);
    gl.vertexAttribPointer(waterPosition, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(waterPosition);
    gl.drawArrays(gl.TRIANGLES, 0, waterPlanePoints.length);

    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.vertexAttribPointer(vPosition, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vPosition);
    gl.drawArrays(gl.TRIANGLES, 0, points.length);

    requestAnimationFrame(render);
}

function updateEyePosition() {
    var horizontalCos = Math.cos(eyeRotation[0]);
    var horizontalSin = Math.sin(eyeRotation[0]);
    var verticalCos = Math.cos(eyeRotation[1]);
    var verticalSin = Math.sin(eyeRotation[1]);

    // eye = vec3(verticalCos * horizontalCos, verticalSin, verticalCos * horizontalSin);
    eye = vec3(at[0] + verticalCos * horizontalCos, at[1] + verticalSin, at[2] + verticalCos * horizontalSin);
    up = vec3(-verticalSin * horizontalCos, verticalCos, -verticalSin * horizontalSin);

    modelViewMatrix = lookAt(eye, at, up);

    gl.useProgram(waterProgram);
    gl.uniform3fv(waterEyeLoc, flatten(eye));
    gl.uniformMatrix4fv(waterModelViewMatrixLoc, false, flatten(modelViewMatrix));
    gl.useProgram(program);
    gl.uniform3fv(eyeLoc, flatten(eye));
    gl.uniformMatrix4fv(modelViewMatrixLoc, false, flatten(modelViewMatrix));
}

function updateLightPosition() {
    var horizontalCos = Math.cos(lightRotation[0]);
    var horizontalSin = Math.sin(lightRotation[0]);
    var verticalCos = Math.cos(lightRotation[1]);
    var verticalSin = Math.sin(lightRotation[1]);

    light = vec3(verticalCos * horizontalCos, verticalSin, verticalCos * horizontalSin);

    gl.useProgram(waterProgram);
    gl.uniform3fv(waterLightLoc, flatten(light));
    gl.useProgram(program);
    gl.uniform3fv(lightLoc, flatten(light));
}

function addEvent() {
    var eyeHorizontal = document.getElementById("eyeHorizontal");
    var eyeVertical = document.getElementById("eyeVertical");
    var lightHorizontal = document.getElementById("lightHorizontal");
    var lightVertical = document.getElementById("lightVertical");

    eyeHorizontal.addEventListener('input', (e) => {
        eyeRotation[0] = e.target.valueAsNumber;
    });
    eyeVertical.addEventListener('input', (e) => {
        eyeRotation[1] = e.target.valueAsNumber;
    });
    lightHorizontal.addEventListener('input', (e) => {
        lightRotation[0] = e.target.valueAsNumber;
    });
    lightVertical.addEventListener('input', (e) => {
        lightRotation[1] = e.target.valueAsNumber;
    });
}

function setUniformLocation() {
    gl.useProgram(waterProgram);
    waterModelViewMatrixLoc = gl.getUniformLocation(waterProgram, "modelViewMatrix");
    nowTimeLoc = gl.getUniformLocation(waterProgram, "nowTime");
    trailsLoc = gl.getUniformLocation(waterProgram, "trails");
    offsetLoc = gl.getUniformLocation(waterProgram, "offset");
    waterLightLoc = gl.getUniformLocation(waterProgram, "lightPosition");
    waterEyeLoc = gl.getUniformLocation(waterProgram, "eyePosition");
    gl.useProgram(program);
    modelViewMatrixLoc = gl.getUniformLocation(program, "modelViewMatrix");
    lightLoc = gl.getUniformLocation(program, "lightPosition");
    eyeLoc = gl.getUniformLocation(program, "eyePosition");
    nodesLoc = gl.getUniformLocation(program, "vNodes");
}

function setConstant() {
    gl.useProgram(waterProgram);
    gl.uniformMatrix4fv(gl.getUniformLocation(waterProgram, "projectionMatrix"), false, flatten(projectionMatrix));
    gl.uniform1f(gl.getUniformLocation(waterProgram, "planeSize"), waterPlaneSize);
    gl.useProgram(program);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "projectionMatrix"), false, flatten(projectionMatrix));
}