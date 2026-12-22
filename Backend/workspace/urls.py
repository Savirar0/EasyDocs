from django.urls import path
from . import views

urlpatterns = [
    path('boards/', views.BoardListView.as_view(), name='board-list-view'),
    path('board/', views.BoardView.as_view(), name='primary-board-view'),
    path('board/<uuid:board_id>/', views.BoardView.as_view(), name='board-view'),

    path('board/galaxy/asset/', views.AssetView.as_view(), name='asset-view-post'),
    path('board/galaxy/asset/<uuid:pk>/', views.AssetView.as_view(), name='asset-view-patch'),

    path('board/galaxy/', views.GalaxyView.as_view(), name='galaxy-view-post'),
    path('board/galaxy/<uuid:pk>/', views.GalaxyView.as_view(), name='galaxy-view-patch'),

    path('board/browsertabs/proxy/', views.BrowserTabProxyView.as_view(), name='browser-tab-proxy'),
    path('board/browsertabs/', views.BrowserTabsView.as_view(), name='browser-tabs-create'),
    path('board/browsertabs/<uuid:pk>/', views.BrowserTabsView.as_view(), name='browser-tabs-detail'),
]