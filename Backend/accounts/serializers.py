from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

class MyTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)

        try:
            profile = user.userprofile
        except AttributeError:
            token['role'] = 'MEMBER'
            token['team_id'] = None
            token['team_name'] = None
        else:
            token['role'] = profile.role
            token['team_id'] = profile.team_id
            token['team_name'] = profile.team.name if profile.team_id else None

        return token