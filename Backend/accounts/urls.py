from django.urls import path
from . import views

urlpatterns = [
    path('register/', views.register, name='register'),
    path('team/', views.TeamView.as_view(), name='team'),
    path('team/join/', views.TeamJoinView.as_view(), name='team-join'),
    path('team/requests/<int:request_id>/', views.TeamJoinRequestView.as_view(), name='team-join-request'),
    path('team/members/<int:user_id>/', views.TeamMemberView.as_view(), name='team-member'),
]