"use strict";

var canvas;
var gl;
var program;

var points = [];
var normals = [];
var joints = [];
var weights = [];
var coords = [];
var materials = [];

var nodes = [];

var normalBuffer, vertexBuffer;
var vPosition, vNormal;

var jointBuffer, weightBuffer;
var vJoint, vWeight;

var coordBuffer, materialBuffer;
var vCoord, vMaterial;

var nodesLoc;

// var projectionMatrix = ortho(-1.50, 1.50, -1.50, 1.50, -5.00, 5.00);
var projectionMatrix = ortho(-150, 150, -150, 150, -500, 500);

var lightDiffuse = vec4(1.0, 1.0, 1.0, 1.0);
var lightSpecular = vec4(1.0, 1.0, 1.0, 1.0);

var light, lightLoc;
var eye, eyeLoc;
var modelViewMatrixLoc, modelViewMatrix;
var at = vec3(0.0, 0.0, 0.0);
var up = vec3(0.0, 1.0, 0.0);

var eyeRotation = vec2(0.0, 0.0);
var lightRotation = vec2(0.0, 0.0);

let modelingByte = [];
let modelJson;
let bufferViewer;

window.onload = function loadImage() {

    document.getElementById('modeling').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            init();
            sliceBuffer(event.target.result);
        }
        reader.readAsArrayBuffer(file);
    })
}

async function sliceBuffer(buffer) {

    modelingByte = [];

    const decoder = new TextDecoder('utf-8');
    const view = new DataView(buffer);

    const magic = view.getUint32(0, true);
    console.log("magic: " + magic);

    const version = view.getUint32(4, true);
    const totalLength = view.getUint32(8, true);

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

    console.log(nodes);
    console.log(flattenMat4(nodes));

    gl.uniformMatrix4fv(nodesLoc, false, flattenMat4(nodes));

    render();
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
        var points = getBufferToVector3(modelJson.accessors[prim.attributes.POSITION].bufferView);
        var normals = getBufferToVector3(modelJson.accessors[prim.attributes.NORMAL].bufferView);
        var joints = getBufferToIntegerVector4(modelJson.accessors[prim.attributes.JOINTS_0].bufferView);
        var weights = getBufferToVector4(modelJson.accessors[prim.attributes.WEIGHTS_0].bufferView);
        var coords = getBufferToVector2(modelJson.accessors[prim.attributes.TEXCOORD_0].bufferView);
        var indices = getBufferToScalar(modelJson.accessors[prim.indices].bufferView);
        var material = prim.material;

        for (let j = 0; j < indices.length; j += 3) {
            setVertex(points, normals, joints, weights, coords, material, indices, j);
        }
    }

    console.log(`tris: ${tris}`);
}

function addNode(matrix, inv, idx, joints) {
    var jointIdx = joints.indexOf(idx);
    if (jointIdx !== -1) {
        nodes[jointIdx] = mult(matrix, inv[jointIdx]);
    }
}

function initNodes() {
    var skins = modelJson.skins[0];
    var inv = getBufferToMat4(modelJson.accessors[skins.inverseBindMatrices].bufferView);
    var joints = skins.joints;

    console.log(inv);
    nodes = [];
    nodes.length = joints.length;

    var nodeArray = modelJson.nodes;
    var idx = modelJson.scenes[0].nodes[0];

    setNodes(idx, nodeArray, mat4(), inv, joints);
}

function setNodes(idx, nodeArray, matrix, inv, joints) {
    var node = nodeArray[idx];

    if (node.translation)
        matrix = mult(matrix, translate(node.translation));
    if (node.rotation)
        matrix = mult(matrix, quaternion(node.rotation));
    if (node.scale)
        matrix = mult(matrix, scalem(node.scale[0], node.scale[1], node.scale[2]));

    addNode(matrix, inv, idx, joints);

    if (node.children) {
        for (let i = 0; i < node.children.length; ++i) {
            setNodes(node.children[i], nodeArray, structuredClone(matrix), inv, joints);
        }
    }
}

function getBufferToFloat(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    return new Float32Array(modelingByte[1].slice(start, start + length));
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

function getBufferToVector2(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    var buf = new Float32Array(modelingByte[1].slice(start, start + length));
    var arr = [];
    for (let i = 0; i < buf.length; i += 2) {
        arr.push(vec2(buf[i], buf[i + 1]));
    }
    return arr;
}

function getBufferToVector3(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    var buf = new Float32Array(modelingByte[1].slice(start, start + length));
    var arr = [];
    for (let i = 0; i < buf.length; i += 3) {
        arr.push(vec3(buf[i], buf[i + 1], buf[i + 2]));
    }
    return arr;
}

function getBufferToVector4(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    var buf = new Float32Array(modelingByte[1].slice(start, start + length));
    var arr = [];
    for (let i = 0; i < buf.length; i += 4) {
        arr.push(vec4(buf[i], buf[i + 1], buf[i + 2], buf[i + 3]));
    }
    return arr;
}

function getBufferToIntegerVector4(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    var buf = new Uint8Array(modelingByte[1].slice(start, start + length));
    var arr = [];
    for (let i = 0; i < buf.length; i += 4) {
        arr.push(vec4(buf[i], buf[i + 1], buf[i + 2], buf[i + 3]));
    }
    return arr;
}

function getBufferToScalar(idx) {
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    return new Uint16Array(modelingByte[1].slice(start, start + length));
}

function flattenMat4(arr) {
    var tmp = new Float32Array(arr.length * 16);

    for (let i = 0; i < arr.length; ++i)
        for (let j = 0; j < 4; ++j)
            for (let k = 0; k < 4; ++k)
                tmp[i * 16 + j + k * 4] = arr[i][j][k];

    return tmp;
}

function getBufferToMat4(idx) {
    console.log(idx);
    var start = modelJson.bufferViews[idx].byteOffset;
    var length = modelJson.bufferViews[idx].byteLength;
    var buf = new Float32Array(modelingByte[1].slice(start, start + length));
    var arr = [];
    for (let i = 0; i < buf.length; i += 16) {
        arr.push(toMat4(buf, i));
    }
    return arr;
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

function init() {
    canvas = document.getElementById("gl-canvas");

    gl = WebGLUtils.setupWebGL(canvas);

    if (!gl) { alert("WebGL isn't available"); }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);

    gl.enable(gl.DEPTH_TEST);

    program = initShaders(gl, "vertex-shader", "fragment-shader");
    gl.useProgram(program);

    setAttributeLocation();
    setUniformLocation();
    setConstant();

    addEvent();
}

function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    updateEyePosition();
    updateLightPosition();

    for (let i = 0; i < points.length; i += 3) {
        gl.drawArrays(gl.TRIANGLES, i, 3);
    }

    // requestAnimationFrame(render);
}

function updateEyePosition() {
    var horizontalCos = Math.cos(eyeRotation[0]);
    var horizontalSin = Math.sin(eyeRotation[0]);
    var verticalCos = Math.cos(eyeRotation[1]);
    var verticalSin = Math.sin(eyeRotation[1]);

    eye = vec3(verticalCos * horizontalCos, verticalSin, verticalCos * horizontalSin);
    up = vec3(-verticalSin * horizontalCos, verticalCos, -verticalSin * horizontalSin);

    modelViewMatrix = lookAt(eye, at, up);

    gl.uniform3fv(eyeLoc, flatten(eye));
    gl.uniformMatrix4fv(modelViewMatrixLoc, false, flatten(modelViewMatrix));
}

function updateLightPosition() {
    var horizontalCos = Math.cos(lightRotation[0]);
    var horizontalSin = Math.sin(lightRotation[0]);
    var verticalCos = Math.cos(lightRotation[1]);
    var verticalSin = Math.sin(lightRotation[1]);

    light = vec3(verticalCos * horizontalCos, verticalSin, verticalCos * horizontalSin);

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

function setAttributeLocation() {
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
}

function setUniformLocation() {
    modelViewMatrixLoc = gl.getUniformLocation(program, "modelViewMatrix");
    lightLoc = gl.getUniformLocation(program, "lightPosition");
    eyeLoc = gl.getUniformLocation(program, "eyePosition");
    nodesLoc = gl.getUniformLocation(program, "vNodes");
}

function setConstant() {
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "projectionMatrix"), false, flatten(projectionMatrix));
}