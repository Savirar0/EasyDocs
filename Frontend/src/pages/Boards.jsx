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
  const [assetDialogOpen, setAssetDialogOpen] = useState(false);
  const [galaxyDialogOpen, setGalaxyDialogOpen] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [galaxyError, setGalaxyError] = useState("");
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [isAddingGalaxy, setIsAddingGalaxy] = useState(false);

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

  const uploadAsset = async (formData) => {
    if (!token) return;

    setAssetError("");
    setIsUploadingAsset(true);
    try {
      const body = new FormData();
      body.append("galaxy", formData.get("galaxy"));
      body.append("title", formData.get("title"));
      body.append("file", formData.get("file"));
      body.append("x_position", "20");
      body.append("y_position", "40");

      const response = await authFetch("http://127.0.0.1:8000/api/workspace/board/galaxy/asset/", {
        method: "POST",
        body,
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(JSON.stringify(data.errors || data));
      }

      await getPrimaryBoard();
      setAssetDialogOpen(false);
    } catch (error) {
      console.error("Asset upload error:", error);
      setAssetError(error.message || "Asset upload failed.");
    } finally {
      setIsUploadingAsset(false);
    }
  };

  const addNewGalaxy = async (formData) => {
    if (!token) return;

    setGalaxyError("");
    setIsAddingGalaxy(true);
    try {
      const response = await authFetch("http://127.0.0.1:8000/api/workspace/board/galaxy/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          board: board.id,
          name: formData.get("name"),
          x_position: 100,
          y_position: 100,
          width: Number(formData.get("width")),
          height: Number(formData.get("height")),
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(JSON.stringify(data.errors || data));
      }

      await getPrimaryBoard();
      setGalaxyDialogOpen(false);
    } catch (error) {
      console.error("Galaxy creation error:", error);
      setGalaxyError(error.message || "Galaxy creation failed.");
    } finally {
      setIsAddingGalaxy(false);
    }
  };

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
          <Dialog
            open={galaxyDialogOpen}
            onOpenChange={(open) => {
              setGalaxyDialogOpen(open);
              if (open) setGalaxyError("");
            }}
          >
            <DialogTrigger render={<Button>+ New Galaxy</Button>} />
            <DialogContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  addNewGalaxy(new FormData(event.currentTarget));
                }}
              >
                <DialogHeader>
                  <DialogTitle>New Galaxy</DialogTitle>
                  <DialogDescription>
                    Add a galaxy to this board.
                  </DialogDescription>
                </DialogHeader>
                <div className="py-4">
                  <Field>
                    <FieldLabel htmlFor="galaxy-name">Galaxy Name</FieldLabel>
                    <Input
                      id="galaxy-name"
                      name="name"
                      type="text"
                      placeholder="Enter a galaxy name"
                      required
                    />
                    <FieldLabel htmlFor="galaxy-width">Width</FieldLabel>
                    <Input
                      id="galaxy-width"
                      name="width"
                      type="number"
                      min="1"
                      max={BOARD_WIDTH}
                      defaultValue="500"
                      required
                    />
                    <FieldLabel htmlFor="galaxy-height">Height</FieldLabel>
                    <Input
                      id="galaxy-height"
                      name="height"
                      type="number"
                      min="1"
                      max={BOARD_HEIGHT}
                      defaultValue="500"
                      required
                    />
                    {galaxyError && <FieldDescription className="text-red-500">{galaxyError}</FieldDescription>}
                  </Field>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" type="button">Close</Button>} />
                  <Button type="submit" disabled={isAddingGalaxy || !board}>
                    {isAddingGalaxy ? "Adding..." : "Add Galaxy"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Dialog
            open={assetDialogOpen}
            onOpenChange={(open) => {
              setAssetDialogOpen(open);
              if (open) setAssetError("");
            }}
          >
            <DialogTrigger render={<Button variant="outline">Upload Asset</Button>} />
            <DialogContent>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  uploadAsset(new FormData(event.currentTarget));
                }}
              >
                <DialogHeader>
                  <DialogTitle>Asset Upload</DialogTitle>
                  <DialogDescription>
                    Fill the inputs below and upload your asset.
                  </DialogDescription>
                </DialogHeader>
                <div className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto px-4 py-4">
                  <Field>
                    <FieldLabel htmlFor="asset-name">Asset Name</FieldLabel>
                    <Input
                      id="asset-name"
                      name="title"
                      type="text"
                      placeholder="Enter your asset name"
                      required
                    />
                    <FieldLabel htmlFor="asset-galaxy">Galaxy</FieldLabel>
                    <select
                      id="asset-galaxy"
                      name="galaxy"
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
                      required
                      disabled={!board?.galaxies?.length}
                    >
                      {board?.galaxies?.map((galaxy) => (
                        <option key={galaxy.id} value={galaxy.id}>{galaxy.name}</option>
                      ))}
                    </select>
                    <FieldLabel htmlFor="asset">Asset file</FieldLabel>
                    <Input id="asset" name="file" type="file" required />
                    <FieldDescription>Select a file to upload.</FieldDescription>
                    {!board?.galaxies?.length && (
                      <FieldDescription>Create a galaxy before uploading an asset.</FieldDescription>
                    )}
                    {assetError && <FieldDescription className="text-red-500">{assetError}</FieldDescription>}
                  </Field>
                </div>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" type="button">Close</Button>} />
                  <Button type="submit" disabled={isUploadingAsset || !board?.galaxies?.length}>
                    {isUploadingAsset ? "Uploading..." : "Upload Asset"}
                  </Button>
                </DialogFooter>
              </form>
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