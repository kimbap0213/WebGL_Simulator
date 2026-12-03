"use strict";

var canvas;
var gl;
var program;

var points = [];
var normals = [];
var joints = [];
var weights = [];
var nodes = [];

var normalBuffer, vertexBuffer;
var vPosition, vNormal;

var jointBuffer, weightBuffer;
var vJoint, vWeight;

var nodesLoc;

var projectionMatrix = ortho(-1.50, 1.50, -1.50, 1.50, -5.00, 5.00);

var lightDiffuse = vec4(1.0, 1.0, 1.0, 1.0);
var lightSpecular = vec4(1.0, 1.0, 1.0, 1.0);

var light, lightLoc;
var eye, eyeLoc;
var modelViewMatrixLoc, modelViewMatrix;
var at = vec3(0.0, 0.0, 0.0);
var up = vec3(0.0, 1.0, 0.0);

var eyeRotation = vec2(0.0, 0.0);
var lightRotation = vec2(0.0, 0.0);

const heightMap = new Image();
const modelingByte = [];
let modelJson;
let bufferViewer;

window.onload = function loadImage() {
    heightMap.src = 'https://raw.githubusercontent.com/kimbap0213/ComputerGraphicsWorkspace/refs/heads/main/Earth/height_map.png';
    heightMap.crossOrigin = 'anonymous';
    heightMap.addEventListener('load', init);

    document.getElementById('modeling').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            sliceBuffer(event.target.result);
        }
        reader.readAsArrayBuffer(file);
    })
}

function sliceBuffer(buffer) {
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

    initVertices();
    initNodes();

    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(normals), gl.STATIC_DRAW);

    gl.vertexAttribPointer(vNormal, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vNormal);

    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.STATIC_DRAW);

    gl.vertexAttribPointer(vPosition, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vPosition);
    
    gl.bindBuffer(gl.ARRAY_BUFFER, jointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(joints), gl.STATIC_DRAW);

    gl.vertexAttribPointer(vJoint, 4, gl.UNSIGNED_SHORT, false, 0, 0);
    gl.enableVertexAttribArray(vJoint);

    gl.bindBuffer(gl.ARRAY_BUFFER, weightBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(weights), gl.STATIC_DRAW);

    gl.vertexAttribPointer(vWeight, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(vWeight);

    gl.uniformMatrix4fv(nodesLoc, false, flatten(nodes));

    console.log(normals);
    console.log(points);
    console.log(joints);
    console.log(weights);
}

let tris = 0;

function setVertex(p, n, j, w, i, idx) {
    for (let k = 0; k < 3; ++k) {
        var target = i[idx + k];

        points.push(p[target]);
        normals.push(n[target][0], n[target][1], n[target][2], 0);
        joints.push(j[target]);
        weights.push(w[target]);
    }

    tris++;
}

function initVertices() {
    var meshes = modelJson.meshes;
    tris = 0;

    for (let i = 11; i < meshes.length; ++i) {
        var prim = meshes[i].primitives[0];
        var points = getBufferToVector3(modelJson.accessors[prim.attributes.POSITION].bufferView);
        var normals = getBufferToVector3(modelJson.accessors[prim.attributes.NORMAL].bufferView);
        var joints = getBufferToIntegerVector4(modelJson.accessors[prim.attributes.JOINTS_0].bufferView);
        var weights = getBufferToVector4(modelJson.accessors[prim.attributes.WEIGHTS_0].bufferView);
        var indices = getBufferToScalar(modelJson.accessors[prim.indices].bufferView);

        for (let j = 0; j < indices.length; j += 3) {
            setVertex(points, normals, joints, weights, indices, j);
        }
    }

    console.log(tris);
}

function initNodes() {
    var nodes = modelJson.nodes;
    var node = nodes[modelJson.scenes[0].nodes[0]];
    var matrix = rotate(node.rotation[0], vec3(node.rotation[1], node.rotation[2], node.rotation[3]));
    matrix = mult(matrix, scalem(node.scale));
    nodes.push(matrix);

    console.log(node.rotation);
    
    var children = node.children;
    for (let i = 0; i < children.length; ++i) {
        var child = nodes[children[i]];
        if (child.skin != null)
            continue;
        setNodes(child, nodes, matrix);
    }
}

function setNodes(node, nodes, matrix) {
    console.log(node);
    console.log(matrix);
    matrix = mult(matrix, rotate(node.rotation[0], vec3(node.rotation[1], node.rotation[2], node.rotation[3])));
    matrix = mult(matrix, translate(node.translation));
    matrix = mult(matrix, scalem(node.scale));
    nodes.push(matrix);

    if (node.children) {
        var children = node.children;
        for (let i = 0; i < children.length; ++i) {
            var child = nodes[children[i]];
            if (child.skin)
                continue;
            setNodes(child, matrix);
        }
    }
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
    render();
}

function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    updateEyePosition();
    updateLightPosition();

    for (let i = 0; i < points.length; i += 3) {
        gl.drawArrays(gl.TRIANGLES, i, 3);
    }

    requestAnimationFrame(render);
}

function setHeightMap() {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, heightMap);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.uniform1i(gl.getUniformLocation(program, "height"), 0);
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
    normalBuffer = gl.createBuffer();
    vertexBuffer = gl.createBuffer();
    jointBuffer = gl.createBuffer();
    weightBuffer = gl.createBuffer();

    vNormal = gl.getAttribLocation(program, "vNormal");
    vPosition = gl.getAttribLocation(program, "vPosition");
    vJoint = gl.getAttribLocation(program, "vJoint");
    vWeight = gl.getAttribLocation(program, "vWeight");
}

function setUniformLocation() {
    modelViewMatrixLoc = gl.getUniformLocation(program, "modelViewMatrix");
    lightLoc = gl.getUniformLocation(program, "lightPosition");
    eyeLoc = gl.getUniformLocation(program, "eyePosition");
    nodesLoc = gl.getUniformLocation(program, "nodes");
}

function setConstant() {
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "projectionMatrix"), false, flatten(projectionMatrix));
}