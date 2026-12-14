from django.shortcuts import get_object_or_404, render
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework import status
from rest_framework.response import Response
from django.contrib.auth.models import User
from django.db.models import Count
import logging
from urllib.parse import urlsplit
from .link_metadata import (
    MetadataFetchError,
    UnsafeLinkError,
    fallback_metadata,
    fetch_link_metadata,
)
from .models import Asset, Board, BrowserTabs, Galaxy
from .serializers import (
    AssetSerializer,
    BrowserTabsSerializer,
    GalaxySerializer,
    BoardSerializer,
)

logger = logging.getLogger(__name__)


def _fetch_browser_tab_metadata(url):
    try:
        return fetch_link_metadata(url)
    except MetadataFetchError as error:
        logger.info(
            "Could not fetch link preview from %s: %s",
            urlsplit(url).hostname,
            error,
        )
        return fallback_metadata(url)


def _save_browser_tab_metadata(browser_tab, metadata):
    browser_tab.title = metadata["title"]
    browser_tab.description = metadata["description"]
    browser_tab.preview_image = (
        metadata["preview_image"]
        if metadata["preview_image"] and len(metadata["preview_image"]) <= 2048
        else None
    )
    browser_tab.favicon_url = (
        metadata["favicon_url"]
        if metadata["favicon_url"] and len(metadata["favicon_url"]) <= 2048
        else None
    )
    if "url" in metadata:
        browser_tab.url = metadata["url"]
    browser_tab.save(
        update_fields=[
            "title",
            "description",
            "preview_image",
            "favicon_url",
            "url",
        ]
    )


# Create your views here.

class BoardListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        company = request.user.userprofile.company
        boards = list(Board.objects.filter(company=company).annotate(
            galaxy_count=Count('galaxies')
        ).values('id', 'name', 'board_type', 'galaxy_count'))

        return Response(boards, status=status.HTTP_200_OK)


class BoardView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, board_id=None):
        company = request.user.userprofile.company

        if board_id:
            board = get_object_or_404(Board, id=board_id, company=company)
        else:
            board = get_object_or_404(Board, company=company, board_type="PRIMARY")

        galaxies = Galaxy.objects.filter(board=board).prefetch_related(
            'assets',
            'browsertabs',
        )

        galaxies_response = []
        for g in galaxies:
            assets = [
                {
                    "id": asset.id, 
                    "name": asset.title, 
                    "file": asset.file.url if asset.file else None, 
                    "x_position": asset.x_position, 
                    "y_position": asset.y_position, 
                    "width": asset.width,
                    "height": asset.height,
                    "uploaded_by": asset.uploaded_by.id if asset.uploaded_by else None,
                } 
                for asset in g.assets.all()
            ]
            browser_tabs = BrowserTabsSerializer(
                g.browsertabs.all(),
                many=True,
            ).data
            galaxies_response.append({
                "id": g.id,
                "name": g.name,
                "x_position": g.x_position,
                "y_position": g.y_position,
                "width": g.width,
                "height": g.height,
                "assets": assets,
                "browsertabs": browser_tabs,
            })

        board_browser_tabs = BrowserTabsSerializer(
            BrowserTabs.objects.filter(board=board, galaxy__isnull=True),
            many=True,
        ).data

        return Response({
            "company": company.name,
            "id": board.id,
            "board": board.name,
            "board_type": board.board_type,
            "galaxies": galaxies_response,
            "browsertabs": board_browser_tabs,
        }, status=status.HTTP_200_OK)

class AssetView(APIView):
    permission_classes = [IsAuthenticated]
    def post(self, request):
        serializer = AssetSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save(uploaded_by=request.user)
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_201_CREATED)

        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        company=request.auth.get("company_id")
        asset_instance = get_object_or_404(Asset, id=pk, galaxy__board__company=company)
        serializer = AssetSerializer(asset_instance, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save(uploaded_by=request.user)
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_200_OK)
        
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        company=request.auth.get("company_id")
        asset_instance = get_object_or_404(Asset, id=pk, galaxy__board__company=company)
        asset_instance.file.delete(save=False)  
        asset_instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
        
class GalaxyView(APIView):
    permission_classes = [IsAuthenticated]
    def post(self, request):
        serializer = GalaxySerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_201_CREATED)
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def patch(self, request, pk):
        company_id = request.auth.get("company_id")
        galaxy_instance = get_object_or_404(Galaxy, id=pk, board__company=company_id)
        serializer = GalaxySerializer(galaxy_instance, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response({"Success":"True", "data":serializer.data}, status=status.HTTP_200_OK)
        return Response({"Success":"False", "errors":serializer.errors}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
            company_id = request.auth.get("company_id")
            galaxy_instance = get_object_or_404(Galaxy, id=pk, board__company=company_id)
            galaxy_instance.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)

class BrowserTabsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = BrowserTabsSerializer(
            data=request.data,
            context={'request': request},
        )
        if serializer.is_valid():
            url = serializer.validated_data.get("url")
            metadata = None
            if url:
                try:
                    metadata = _fetch_browser_tab_metadata(url)
                except UnsafeLinkError as error:
                    return Response(
                        {"Success": "False", "errors": {"url": [str(error)]}},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            browser_tab = serializer.save(created_by=request.user)
            browser_tab.default_width = browser_tab.width
            browser_tab.default_height = browser_tab.height
            browser_tab.save(update_fields=['default_width', 'default_height'])
            if metadata:
                _save_browser_tab_metadata(browser_tab, metadata)
                serializer = BrowserTabsSerializer(
                    browser_tab,
                    context={'request': request},
                )
            return Response(
                {"Success": "True", "data": serializer.data},
                status=status.HTTP_201_CREATED,
            )
        return Response(
            {"Success": "False", "errors": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    def patch(self, request, pk):
        company = request.user.userprofile.company
        browser_tab = get_object_or_404(
            BrowserTabs,
            id=pk,
            board__company=company,
        )
        serializer = BrowserTabsSerializer(
            browser_tab,
            data=request.data,
            partial=True,
            context={'request': request},
        )
        if serializer.is_valid():
            url_was_provided = "url" in serializer.validated_data
            url = serializer.validated_data.get("url")
            metadata = None
            if url_was_provided and url:
                try:
                    metadata = _fetch_browser_tab_metadata(url)
                except UnsafeLinkError as error:
                    return Response(
                        {"Success": "False", "errors": {"url": [str(error)]}},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

            serializer.save()
            if url_was_provided:
                if url:
                    _save_browser_tab_metadata(browser_tab, metadata)
                else:
                    browser_tab.description = ""
                    browser_tab.preview_image = None
                    browser_tab.favicon_url = None
                    browser_tab.save(
                        update_fields=[
                            "description",
                            "preview_image",
                            "favicon_url",
                        ]
                    )
                serializer = BrowserTabsSerializer(
                    browser_tab,
                    context={'request': request},
                )
            return Response(
                {"Success": "True", "data": serializer.data},
                status=status.HTTP_200_OK,
            )
        return Response(
            {"Success": "False", "errors": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    def delete(self, request, pk):
        company = request.user.userprofile.company
        browser_tab = get_object_or_404(
            BrowserTabs,
            id=pk,
            board__company=company,
        )
        browser_tab.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
               