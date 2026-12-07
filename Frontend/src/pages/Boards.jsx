import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/auth";
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  MiniMap,
  Panel,
} from "@xyflow/react";
import "../index.css";
import { Button } from "@/components/ui/button";
import { 
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
 } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field"

const BOARD_WIDTH = 3000;
const BOARD_HEIGHT = 2000;
const BOARD_BOUNDS = [
  [0, 0],
  [BOARD_WIDTH, BOARD_HEIGHT],
];

function Boards() {
  const { role, companyId, companyName, token, authFetch } = useAuth();
  const [board, setBoard] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);

  const mapBoardNodes = (galaxiesList = []) => {
    const flowNodes = [];

    galaxiesList.forEach((galaxy) => {
      const width = Number(galaxy.width) || 500;
      const height = Number(galaxy.height) || 500;
      const rawX = Number(galaxy.x_position) || 0;
      const rawY = Number(galaxy.y_position) || 0;
      const clampedX = Math.min(Math.max(rawX, 0), BOARD_WIDTH - width);
      const clampedY = Math.min(Math.max(rawY, 0), BOARD_HEIGHT - height);

      flowNodes.push({
        id: String(galaxy.id),
        position: {
          x: clampedX,
          y: clampedY,
        },
        style: {
          width,
          height,
          backgroundColor: "rgba(241, 245, 249, 0.6)",
          border: "1px dashed #94a3b8",
          borderRadius: "12px",
        },
        data: {
          label: galaxy.name,
          nodeCategory: "galaxy",
        },
      });

      (galaxy.assets || []).forEach((asset) => {
        flowNodes.push({
          id: String(asset.id),
          parentId: String(galaxy.id),
          extent: "parent",
          position: {
            x: Number(asset.x_position) || 20,
            y: Number(asset.y_position) || 40,
          },
          data: {
            label: asset.name,
            file: asset.file,
            uploadedBy: asset.uploaded_by,
            nodeCategory: "asset",
          },
        });
      });
    });

    return flowNodes;
  };

  const getPrimaryBoard = async () => {
    if (!token) return;

    try {
      const response = await authFetch(
        "http://127.0.0.1:8000/api/workspace/board/"
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch board (${response.status})`);
      }
      const data = await response.json();
      setBoard(data);
      setNodes(mapBoardNodes(data.galaxies));
    } catch (error) {
      console.error("Dashboard Fetch Error:", error);
    }
  };

  const handleNodeDragStop = async (event, node) => {
    if (!token) return;

    const url = node.parentId
      ? `http://127.0.0.1:8000/api/workspace/board/galaxy/asset/${node.id}/`
      : `http://127.0.0.1:8000/api/workspace/board/galaxy/${node.id}/`;

    try {
      const response = await authFetch(url, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          x_position: Math.round(node.position.x),
          y_position: Math.round(node.position.y),
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to save position (${response.status})`);
      }
    } catch (error) {
      console.error("Position Update Error:", error);
    }
  };

  const uploadAsset = async (galaxy, asset)=>{
    if (!token) return;
    try{
      const response = await authFetch(`http://127.0.0.1:8000/api/workspace/board/galaxy/asset/`,{
        method: "POST",
        headers: {
          "Content-Type":"application/json",
        },
        body: JSON.stringify({
          "galaxy": galaxy,
          "name": asset.name,
          "asset": asset.asset,
          "x_position": {/*something default*/},
          "x_position": {/*something default*/},
          "uploaded_by":{/*Current user*/},
        }),
      });
    }catch (error){
      console.error("Asset upload error:", error);
    }
  }

  const addNewGalaxy = async (galaxy)=>{
    if (!token) return;
    try{
      const response = await authFetch(`http://127.0.0.1:8000/api/workspace/board/galaxy/`,{
        method: "POST",
        headers: {
          "Content-Type":"application/json",
        },
        body: JSON.stringify({
          "board": galaxy.board,
          "name": galaxy.name,
          "asset": asset.asset,
          "x_position": {/*something default*/},
          "x_position": {/*something default*/},
          "width": galaxy.width,
          "height": galaxy.height,
        }),
      });
    }catch (error){
      console.error("Galaxy creation error:", error);
    }
  }

  useEffect(() => {
    getPrimaryBoard();
  }, [token]);

  return (
    <div className="relative w-screen h-screen bg-slate-50">
      {board && (
        <div className="absolute top-4 left-4 z-10 rounded-lg bg-white/80 backdrop-blur px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm border border-slate-200">
          {board.company} · {board.board}
        </div>
      )}
      <ReactFlow
        nodes={nodes}
        onNodesChange={onNodesChange}
        onNodeDragStop={handleNodeDragStop}
        nodeExtent={BOARD_BOUNDS}
        translateExtent={BOARD_BOUNDS}
        defaultViewport={{ x: 0, y: 0, zoom: 0.85 }}
        minZoom={0.4}
        maxZoom={1.5}
      >
        <Background variant="dots" gap={20} size={2} color="#cbd5e1" />
        <Controls />
        <Panel className="bg-white/90 backdrop-blur border border-black shadow-md rounded-full px-4 py-2" position="bottom-center">
          <Button>
            + New Galaxy
          </Button>

          <Dialog>
            <DialogTrigger render={<Button variant="outline">Upload Asset</Button>} />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Asset Upload</DialogTitle>
                <DialogDescription>
                  Fill the inputs below and upload your asset. (.png,.jpeg,.jpeg,.mp4....etc)
                </DialogDescription>
              </DialogHeader>
              <div className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto px-4">

                <Field>
                  <FieldLabel htmlFor="asset-name">Asset Name</FieldLabel>
                  <Input
                    id="asset-name"
                    type="text"
                    placeholder="Enter your asset name"
                  />
                  {/* Add option to choose galaxy field here, shadcn */}
                  <FieldLabel htmlFor="asset">Asset file</FieldLabel>
                  <Input id="asset" type="file" />
                  <FieldDescription>Select a asset to upload.</FieldDescription>
                </Field>
              </div>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">Close</Button>} />
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog>
            <DialogTrigger render={<Button variant="outline">More</Button>} />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Sticky Footer</DialogTitle>
                <DialogDescription>
                  This dialog has a.
                </DialogDescription>
              </DialogHeader>
              <div className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto px-4">
                <p className="mb-4 leading-normal">
                  l
                </p>
              </div>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">Close</Button>} />
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Panel>
        <MiniMap pannable zoomable />
      </ReactFlow>
    </div>
  );
}

export default Boards;