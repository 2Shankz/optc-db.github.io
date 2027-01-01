(function() {

angular.module('optc').config(function($stateProvider, $urlRouterProvider) {

    $urlRouterProvider.otherwise('/search/');

    $stateProvider

        .state('main',{
            templateUrl: 'views/main.html',
            controller: 'MainCtrl',
            abstract: true
        })

        .state('main.search',{
            url: '^/search/:query',
            reloadOnSearch: false,
            views: { '-': { template: '<div></div>' } }
        })
        
        .state('main.search.view',{
            url: '^/view/:id?query',
            params: { previous: [ ] },
            resolve: { details: function() { return CharUtils.loadDetails(true); } },
            views: {
                'popup@': {
                    templateUrl: 'views/details.html',
                    controller: 'DetailsCtrl',
                }
            },
        });

});

})();
